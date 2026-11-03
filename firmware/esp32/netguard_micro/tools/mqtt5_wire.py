"""Small MQTT 5/TLS test client using Python stdlib, for lab tools only.
Does not implement a broker or simulate firmware; no secret logging.
"""
import socket
import ssl
import struct
from collections import deque


def varint(n):
    result = bytearray()
    while True:
        b, n = n % 128, n // 128
        result.append(b | (128 if n else 0))
        if not n:
            return bytes(result)


def string(s):
    raw = s.encode()
    return struct.pack("!H", len(raw)) + raw


class Client:
    def __init__(self, host, port, ca, user, password, client_id, cert=None, key=None):
        context = ssl.create_default_context(cafile=str(ca))
        if cert:
            context.load_cert_chain(cert, key)
        self.sock = context.wrap_socket(socket.create_connection((host, port), timeout=4), server_hostname=host)
        self.packet_id = 0
        self.messages = deque()
        self.sock.settimeout(5)
        self.send(0x10, string("MQTT") + bytes([5, 0xC2]) + struct.pack("!H", 30) + b"\0" +
                  string(client_id) + string(user) + string(password))
        kind, body = self.recv()
        if kind >> 4 != 2 or len(body) < 3 or body[1] != 0:
            self.close()
            raise RuntimeError("MQTT5 CONNACK rejected")

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    def read(self, n):
        result = b""
        while len(result) < n:
            piece = self.sock.recv(n - len(result))
            if not piece:
                raise ConnectionError("MQTT connection closed")
            result += piece
        return result

    def send(self, kind, body):
        self.sock.sendall(bytes([kind]) + varint(len(body)) + body)

    def recv(self):
        kind = self.read(1)[0]
        n, shift = 0, 0
        for _ in range(4):
            b = self.read(1)[0]
            n += (b & 127) << shift
            if b < 128:
                if n > 65536:
                    raise ValueError("Oversized MQTT packet")
                return kind, self.read(n)
            shift += 7
        raise ValueError("Malformed MQTT length")

    def next_id(self):
        self.packet_id = self.packet_id % 65535 + 1
        return struct.pack("!H", self.packet_id)

    def subscribe(self, topic):
        pid = self.next_id()
        self.send(0x82, pid + b"\0" + string(topic) + b"\1")
        kind, body = self.wait_control(9)
        if kind >> 4 != 9 or body[:2] != pid or body[-1] != 1:
            raise RuntimeError("QoS1 subscription rejected")

    def publish(self, topic, payload):
        pid = self.next_id()
        self.send(0x32, string(topic) + pid + b"\0" + payload.encode())
        kind, body = self.wait_control(4)
        if kind >> 4 != 4 or body[:2] != pid or (len(body) > 2 and body[2] >= 0x80):
            raise RuntimeError("PUBACK rejected")

    def wait_control(self, expected):
        while True:
            kind, body = self.recv()
            if kind >> 4 == 3:
                self.messages.append(self.decode_message(kind, body))
            elif kind >> 4 == expected:
                return kind, body
            elif kind >> 4 == 14:
                raise RuntimeError("Broker disconnected client")

    def decode_message(self, kind, body):
        n = struct.unpack("!H", body[:2])[0]
        topic, offset = body[2:2+n].decode(), 2+n
        qos = (kind >> 1) & 3
        if qos:
            pid, offset = body[offset:offset+2], offset+2
            self.send(0x40, pid + b"\0\0")
        props, shift = 0, 0
        while True:
            b = body[offset]
            offset += 1
            props += (b & 127) << shift
            if b < 128:
                break
            shift += 7
        return topic, body[offset+props:].decode()

    def message(self):
        if self.messages:
            return self.messages.popleft()
        while True:
            kind, body = self.recv()
            if kind >> 4 != 3:
                continue
            return self.decode_message(kind, body)

    def close(self):
        try:
            self.send(0xE0, b"")
        except OSError:
            pass
        self.sock.close()
