package vectors

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"strings"

	"golang.org/x/net/dns/dnsmessage"
	"netguard/edge/internal/commands"
)

func (r *Runner) dns(ctx context.Context, c commands.Command, result *Result) {
	q := c.Parameters.DNSQuery
	domain := q.Domain
	if !strings.HasSuffix(domain, ".") {
		domain += "."
	}
	details := map[string]any{"server": c.TargetIP, "queryDomain": q.Domain, "queryType": "A", "resolvedIps": []string{}}
	result.Metrics["dnsDetails"] = details
	name, err := dnsmessage.NewName(domain)
	if err != nil {
		result.Status = "ERROR"
		result.Error = "DNS_INVALID_NAME"
		return
	}
	var seed [2]byte
	if _, err = rand.Read(seed[:]); err != nil {
		result.Status = "ERROR"
		result.Error = "DNS_RANDOM_FAILED"
		return
	}
	id := binary.BigEndian.Uint16(seed[:])
	question := dnsmessage.Question{Name: name, Type: dnsmessage.TypeA, Class: dnsmessage.ClassINET}
	query := dnsmessage.Message{Header: dnsmessage.Header{ID: id, RecursionDesired: true}, Questions: []dnsmessage.Question{question}}
	payload, err := query.Pack()
	if err != nil {
		result.Status = "ERROR"
		result.Error = "DNS_PACK_FAILED"
		return
	}
	response, err := r.exchangeDNS(ctx, "udp", Address(c), payload)
	var message dnsmessage.Message
	if err == nil {
		err = message.Unpack(response)
		if err == nil {
			err = validDNS(message, id, question)
		}
	}
	if err == nil && message.Truncated {
		response, err = r.exchangeDNS(ctx, "tcp", Address(c), payload)
		if err == nil {
			err = message.Unpack(response)
			if err == nil {
				err = validDNS(message, id, question)
			}
			if err == nil && message.Truncated {
				err = errors.New("truncated TCP DNS")
			}
		}
	}
	if err != nil {
		result.Status, result.Error = diagnose(err)
		if result.Error == "NETWORK_ERROR" {
			result.Error = "DNS_INVALID_RESPONSE"
		}
		details["error"] = result.Error
		return
	}
	rcodes := map[dnsmessage.RCode]string{dnsmessage.RCodeSuccess: "NOERROR", dnsmessage.RCodeFormatError: "FORMERR", dnsmessage.RCodeServerFailure: "SERVFAIL", dnsmessage.RCodeNameError: "NXDOMAIN", dnsmessage.RCodeNotImplemented: "NOTIMP", dnsmessage.RCodeRefused: "REFUSED"}
	rcode, ok := rcodes[message.RCode]
	if !ok {
		rcode = message.RCode.String()
	}
	details["responseCode"] = rcode
	details["authoritative"] = message.Authoritative
	ips := []string{}
	answers := []map[string]any{}
	for i, answer := range message.Answers {
		if i >= 16 {
			details["answersTruncated"] = true
			break
		}
		switch body := answer.Body.(type) {
		case *dnsmessage.AResource:
			ip := net.IP(body.A[:]).String()
			ips = append(ips, ip)
			answers = append(answers, map[string]any{"name": answer.Header.Name.String(), "type": "A", "value": ip, "ttl": answer.Header.TTL})
		case *dnsmessage.CNAMEResource:
			answers = append(answers, map[string]any{"name": answer.Header.Name.String(), "type": "CNAME", "value": body.CNAME.String(), "ttl": answer.Header.TTL})
		}
	}
	details["resolvedIps"] = ips
	details["answers"] = answers
	// NXDOMAIN is a DNS response, not a generic execution error. Other RCODEs
	// are also preserved for Backend's policy evaluation.
	if message.RCode == dnsmessage.RCodeSuccess && len(ips) > 0 {
		result.ObservedResult = "ALLOWED"
	}
}

func validDNS(m dnsmessage.Message, id uint16, q dnsmessage.Question) error {
	if !m.Response || m.ID != id || m.OpCode != 0 || len(m.Questions) != 1 || m.Questions[0].Type != q.Type || m.Questions[0].Class != q.Class || !strings.EqualFold(m.Questions[0].Name.String(), q.Name.String()) {
		return errors.New("DNS response mismatch")
	}
	return nil
}

func (r *Runner) exchangeDNS(ctx context.Context, network, address string, payload []byte) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	conn, err := r.Dial(ctx, network, address)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	if deadline, ok := ctx.Deadline(); ok {
		if err = conn.SetDeadline(deadline); err != nil {
			return nil, err
		}
	}
	if network == "tcp" {
		packet := make([]byte, 2+len(payload))
		binary.BigEndian.PutUint16(packet, uint16(len(payload)))
		copy(packet[2:], payload)
		if _, err = io.Copy(conn, strings.NewReader(string(packet))); err != nil {
			return nil, dnsContextError(ctx, err)
		}
		var length [2]byte
		if _, err = io.ReadFull(conn, length[:]); err != nil {
			return nil, dnsContextError(ctx, err)
		}
		response := make([]byte, int(binary.BigEndian.Uint16(length[:])))
		_, err = io.ReadFull(conn, response)
		return response, dnsContextError(ctx, err)
	}
	if _, err = conn.Write(payload); err != nil {
		return nil, dnsContextError(ctx, err)
	}
	buf := make([]byte, 65535)
	n, err := conn.Read(buf)
	return buf[:n], dnsContextError(ctx, err)
}
func dnsContextError(ctx context.Context, err error) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}
