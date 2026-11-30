import fs from 'node:fs';
import os from 'node:os';

const PRIVATE_V4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
// Container/VM bridges and VPN tunnels (Linux, macOS and Windows names): a phone can't reach the app through these.
const VIRTUAL_IF = /^(docker|br-|bridge|veth|virbr|vboxnet|vmnet|vEthernet|utun|tun|tap|wg|zt)|virtualbox|vmware|hyper-v/i;

/**
 * Addresses a phone on the same Wi-Fi can open, best first. Empty inside Docker, where the
 * interfaces are the container's own.
 */
export function lanUrls(
  port: number,
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = safeInterfaces(),
  inDocker = fs.existsSync('/.dockerenv'),
): string[] {
  if (inDocker) return [];
  const urls: string[] = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (VIRTUAL_IF.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal && PRIVATE_V4.test(a.address)) urls.push(`http://${a.address}:${port}`);
    }
  }
  // Home routers almost always hand out 192.168.x.x.
  const rank = (u: string) => (u.includes('//192.168.') ? 0 : 1);
  return urls.sort((a, b) => rank(a) - rank(b)).slice(0, 3);
}

/** Android (Termux) can refuse to list network interfaces; that must not stop the server. */
function safeInterfaces(): NodeJS.Dict<os.NetworkInterfaceInfo[]> {
  try {
    return os.networkInterfaces();
  } catch {
    return {};
  }
}
