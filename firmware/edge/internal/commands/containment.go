package commands

import "net/netip"

// Same containment ranges as main's topology/helpers/cidr.helper.ts. Every
// address must also appear explicitly in the locally reviewed policy.
var labPrefixes = []netip.Prefix{
	netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("100.64.0.0/10"),
}

func AllowedTargetIPv4(ip netip.Addr) bool {
	if !ip.Is4() {
		return false
	}
	if ip.IsPrivate() || ip.IsLoopback() {
		return true
	}
	for _, prefix := range labPrefixes {
		if prefix.Contains(ip) {
			return true
		}
	}
	return false
}
