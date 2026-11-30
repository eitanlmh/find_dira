import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { lanUrls } from '../src/lan';

const v4 = (address: string, internal = false) => ({ address, family: 'IPv4', internal }) as NetworkInterfaceInfo;

describe('lanUrls', () => {
  const interfaces = {
    lo: [v4('127.0.0.1', true)],
    eth0: [v4('10.0.0.5'), { address: 'fe80::1', family: 'IPv6', internal: false } as NetworkInterfaceInfo],
    wlan0: [v4('192.168.1.23')],
    docker0: [v4('172.17.0.1')],
    'vEthernet (WSL)': [v4('172.20.16.1')],
    'VirtualBox Host-Only Network': [v4('192.168.56.1')],
    bridge100: [v4('192.168.64.1')],
    utun4: [v4('10.8.0.2')],
    ppp0: [v4('203.0.113.9')],
  };

  it('lists private addresses a phone can reach, home Wi-Fi first', () => {
    expect(lanUrls(8787, interfaces, false)).toEqual(['http://192.168.1.23:8787', 'http://10.0.0.5:8787']);
  });

  it('prints nothing inside Docker', () => {
    expect(lanUrls(8787, interfaces, true)).toEqual([]);
  });
});
