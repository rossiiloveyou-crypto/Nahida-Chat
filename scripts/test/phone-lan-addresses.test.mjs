/**
 * 手机连接地址语义（2026-12-29 修复）：
 * 电脑上能打开的地址 ≠ 手机上能打开；VMnet / vEthernet / 169.254 这类必须过滤。
 *
 * 跑法：node scripts/test/phone-lan-addresses.test.mjs
 */
import { bundleModule, createChecker, p } from './qq-test-util.mjs'
const { check, done } = createChecker()
const { lanAddresses, isVirtualAdapter } = await bundleModule('phone-lan-addresses',
  'export { lanAddresses, isVirtualAdapter } from ' + JSON.stringify(p('src/main/features/phone/addresses.ts')))

const entry = (address, family = 'IPv4', internal = false) => ({ address, family, internal })
const hosts = (interfaces) => lanAddresses(interfaces).sort()

// 真机现场快照：VMnet1/VMnet8 都在，但只有以太网 192.168.10.7 是手机能连的
const realMachine = {
  '以太网': [entry('192.168.10.7')],
  'VMware Network Adapter VMnet1': [entry('192.168.101.1')],
  'VMware Network Adapter VMnet8': [entry('192.168.162.1')],
  'Loopback Pseudo-Interface 1': [entry('127.0.0.1', 'IPv4', true)]
}
check('真机场景：只剩以太网 192.168.10.7（VMnet1/VMnet8 被排除）',
  JSON.stringify(lanAddresses(realMachine)) === JSON.stringify(['192.168.10.7']), lanAddresses(realMachine).join(','))
check('VMnet1 的 192.168.101.1 不再出现在手机地址里', !lanAddresses(realMachine).includes('192.168.101.1'))
check('VMnet8 的 192.168.162.1 不再出现在手机地址里', !lanAddresses(realMachine).includes('192.168.162.1'))

// 链路本地 169.254.x（APIPA：网卡没连网时自分配）必须排除
check('169.254 链路本地被排除',
  hosts({ '以太网': [entry('192.168.10.7'), entry('169.254.23.23')] }).join(',') === '192.168.10.7')
check('只有 169.254 时返回空列表（界面会提示没有可用局域网地址）',
  lanAddresses({ 'WLAN': [entry('169.254.23.23')] }).length === 0)

// 常见虚拟/隧道网卡名
const virtualNames = [
  'VMware Network Adapter VMnet1', 'VMware Network Adapter VMnet8', 'VirtualBox Host-Only Network',
  'vEthernet (WSL)', 'vEthernet (Default Switch)', 'Docker Bridge', 'br-1a2b3c', 'veth1234', 'virbr0',
  'TAP-Windows Adapter V9', 'utun3', 'awdl0', 'wg0', 'WireGuard Tunnel', 'Tailscale', 'ZeroTier One [abc]',
  '蓝牙网络连接', 'Bluetooth Network Connection', 'Hamachi', 'Radmin VPN', 'Npcap Loopback Adapter',
  'Wintun Userspace Tunnel', 'OpenVPN Wintun', 'Clash', 'Mihomo', 'sing-box', 'Teredo Tunneling Pseudo-Interface'
]
for (const name of virtualNames) {
  check('虚拟/隧道网卡名被排除：' + name, isVirtualAdapter(name) === true)
}
const realNames = ['以太网', 'WLAN', 'Wi-Fi', 'Ethernet', 'Ethernet 2', '以太网 2', 'en0', 'eth0', 'wlan0', 'Realtek Gaming 2.5GbE Family Controller']
for (const name of realNames) {
  check('真实网卡名保留：' + name, isVirtualAdapter(name) === false)
}

// 原有语义不回退：internal、127、IPv6、非 IP、重复都要处理
check('internal / 127 / IPv6 / 非 IPv4 被排除，重复地址去重',
  hosts({
    a: [entry('192.168.1.12'), entry('192.168.1.12'), entry('localhost'), entry('fe80::1', 'IPv6'), entry('10.9.0.1', 'IPv4', true)],
    b: [entry('10.0.0.7'), entry('127.12.3.4'), entry('::1', 'IPv6')]
  }).join(',') === '10.0.0.7,192.168.1.12')
check('空表与 undefined 列表不崩', lanAddresses({}).length === 0 && lanAddresses({ x: undefined }).length === 0)
check('保持系统枚举顺序', JSON.stringify(lanAddresses({ '以太网': [entry('192.168.10.7')], WLAN: [entry('10.0.0.8')] })) === JSON.stringify(['192.168.10.7', '10.0.0.8']))

done()
