"""Restrict the read-only dashboard to local and private IPv4 connections."""
from ipaddress import IPv4Address, IPv4Network


_NETWORKS = tuple(IPv4Network(block) for block in (
    '127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16',
))


def local_ipv4(value):
    try:
        address = IPv4Address(value)
    except ValueError:
        return False
    return any(address in network for network in _NETWORKS)


def local_request(handler, ports):
    """Accept literal LAN addresses, never resolve arbitrary Host names or trust proxies."""
    hosts = handler.headers.get_all('Host', [])
    if len(hosts) != 1 or not local_ipv4(handler.client_address[0]):
        return False
    host, colon, port = hosts[0].partition(':')
    if (port if colon else '80') not in {str(p) for p in ports}:
        return False
    return host.lower() == 'localhost' or local_ipv4(host)
