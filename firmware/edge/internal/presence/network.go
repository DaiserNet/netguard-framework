package presence

import (
	"context"
	"errors"
	"net"
	"net/netip"
)

// InterfaceIPv4 reads the explicitly selected lab interface. It does not dial
// a public host, change routes or accidentally choose the Internet interface.
func InterfaceIPv4(ctx context.Context, name string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	iface, err := net.InterfaceByName(name)
	if err != nil {
		return "", errors.New("PRESENCE_INTERFACE_NOT_FOUND")
	}
	if iface.Flags&net.FlagUp == 0 {
		return "", errors.New("PRESENCE_INTERFACE_DOWN")
	}
	addresses, err := iface.Addrs()
	if err != nil {
		return "", errors.New("PRESENCE_INTERFACE_UNREADABLE")
	}
	var candidates []string
	for _, address := range addresses {
		candidates = append(candidates, address.String())
	}
	return selectIPv4(candidates)
}

func selectIPv4(addresses []string) (string, error) {
	var selected netip.Addr
	for _, text := range addresses {
		prefix, err := netip.ParsePrefix(text)
		if err != nil {
			continue
		}
		addr := prefix.Addr().Unmap()
		if !addr.Is4() || !addr.IsGlobalUnicast() || addr.IsLoopback() || addr.IsLinkLocalUnicast() {
			continue
		}
		if selected.IsValid() && selected != addr {
			return "", errors.New("PRESENCE_INTERFACE_AMBIGUOUS_IPV4")
		}
		selected = addr
	}
	if !selected.IsValid() {
		return "", errors.New("PRESENCE_IPV4_UNAVAILABLE")
	}
	return selected.String(), nil
}
