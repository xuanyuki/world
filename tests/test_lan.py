from email.message import Message
from types import SimpleNamespace
import unittest

from lan import local_request


class LanTests(unittest.TestCase):
    def permits(self, host, address='192.168.1.34', port=8765, duplicate=False):
        headers=Message()
        if host is not None:
            headers['Host']=host
        if duplicate:
            headers['Host']='127.0.0.1:8765'
        headers['X-Forwarded-For']='127.0.0.1'
        request=SimpleNamespace(headers=headers,client_address=(address,1234))
        return local_request(request,{port,18765})

    def test_local_addresses_and_remapped_ports(self):
        for host in ('localhost:8765','127.0.0.1:8765','192.168.12.2:8765',
                     '172.16.0.1:18765','172.31.255.254:8765','10.10.12.5:8765'):
            self.assertTrue(self.permits(host),host)
        self.assertTrue(self.permits('10.2.1.8',port=80))

    def test_foreign_and_malformed_headers_and_public_source_rejected(self):
        for host in (None,'0.0.0.0:8765','10.0.0.1:8888','127.0.0.1:8765@outside',
                     'localhost.other:8765','example.org:8765','192.168.1.1:8765:1234',
                     '172.32.0.1:8765','10.0.0.1','127.1:8765','203.0.113.1:8765'):
            self.assertFalse(self.permits(host),host)
        self.assertFalse(self.permits('localhost:8765',duplicate=True))
        self.assertFalse(self.permits('10.10.12.5:8765',address='203.0.113.42'))
