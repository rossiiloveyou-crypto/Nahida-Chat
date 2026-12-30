import { isIPv4 } from 'node:net'
import type { NetworkInterfaceInfo } from 'node:os'

/**
 * 虚拟网卡 / 隧道网卡的名字特征。
 *
 * 这些地址在电脑本机都能打开，但手机上没有对应的路由 —— 表现为一直转圈（不是拒绝访问）。
 * 典型：VMware 的 VMnet1(192.168.101.1) / VMnet8(192.168.162.1)、Hyper-V/WSL 的
 * vEthernet、Docker 网桥、VPN 隧道（tun/tap/wg/utun）、蓝牙网络等。
 */
const VIRTUAL_ADAPTER = /(vmware|vmnet|virtualbox|vbox|virtual|vethernet|hyper-v|wsl|docker|veth|virbr|podman|tun\d|tap\d|tap-|-tap|wireguard|^wg\d|tailscale|zerotier|utun|awdl|llw|^br-|^bridge\d|蓝牙|bluetooth|hamachi|radmin|npcap|wintun|openvpn|clash|mihomo|sing-box|loopback|vpn|teredo|isatap|6to4)/i

export function isVirtualAdapter(name: string): boolean {
  return VIRTUAL_ADAPTER.test(name)
}

/**
 * 手机**可能**连得上的局域网 IPv4 地址，保持系统枚举顺序并去重。
 *
 * 排除：internal、非 IPv4、127.x 环回、169.254.x 链路本地（APIPA，网卡未连网时的自分配地址），
 * 以及虚拟/隧道网卡（按网卡名判断 —— 它们的 IP 也是电脑自己的，手机没有到它们的路由）。
 */
export function lanAddresses(interfaces: Record<string, NetworkInterfaceInfo[] | undefined>): string[] {
  const hosts = new Set<string>()
  for (const [name, list] of Object.entries(interfaces)) {
    if (isVirtualAdapter(name)) continue
    for (const info of list ?? []) {
      if (String(info.family) !== 'IPv4' || info.internal) continue
      const address = info.address
      if (!isIPv4(address) || address.startsWith('127.') || address.startsWith('169.254.')) continue
      hosts.add(address)
    }
  }
  return [...hosts]
}
