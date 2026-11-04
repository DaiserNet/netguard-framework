"""Capture only one authorized lab node; run in a NET_RAW-enabled container.

Writes PCAP for TLS inspection and JSONL IP headers for containment evidence.
No addresses outside the selected node are retained.
"""
import argparse
import json
from pathlib import Path
import socket
import struct
import time


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--interface', default='enp0s25')
    p.add_argument('--node', default='192.168.50.251')
    p.add_argument('--seconds', type=int, default=500)
    p.add_argument('--out', type=Path, required=True)
    args = p.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    sock = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(3))
    sock.bind((args.interface, 0))
    sock.settimeout(.5)
    with (args.out/'node.pcap').open('wb') as pcap, (args.out/'packets.jsonl').open('w') as log:
        pcap.write(struct.pack('<IHHIIII', 0xa1b2c3d4, 2, 4, 0, 0, 65535, 1))
        end = time.monotonic()+args.seconds
        while time.monotonic() < end and not (args.out/'stop-capture').exists():
            try:
                packet = sock.recv(65535)
            except socket.timeout:
                continue
            if len(packet) < 34 or packet[12:14] != b'\x08\x00':
                continue
            src = socket.inet_ntoa(packet[26:30])
            dst = socket.inet_ntoa(packet[30:34])
            if args.node not in (src, dst):
                continue
            now = time.time()
            pcap.write(struct.pack('<IIII', int(now), int(now % 1*1e6), len(packet), len(packet)))
            pcap.write(packet)
            pcap.flush()
            offset = 14+(packet[14] & 15)*4
            info = dict(at=now*1000, src=src, dst=dst, protocol=packet[23], bytes=len(packet))
            if packet[23] in (6, 17) and len(packet) >= offset+4:
                info['srcPort'], info['dstPort'] = struct.unpack('!HH', packet[offset:offset+4])
                if packet[23] == 6 and len(packet) >= offset+20:
                    info['flags'] = packet[offset+13]
                    payload = packet[offset+((packet[offset+12] >> 4)*4):]
                    info['payloadBytes'] = len(payload)
                    if info['srcPort'] == 8885 or info['dstPort'] == 8885:
                        info['tlsRecordType'] = payload[0] if payload else None
                        info['cleartextMarkers'] = any(m in payload for m in (b'"executionId"', b'"nodeId"', b'RUN_AUDIT'))
            log.write(json.dumps(info)+'\n')
            log.flush()
    sock.close()


if __name__ == '__main__':
    main()
