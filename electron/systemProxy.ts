import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { app } from 'electron'

const REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'

interface ProxyBackup {
  proxyEnable: string | null
  proxyServer: string | null
  proxyOverride: string | null
  autoConfigUrl: string | null
  createdAt: number
}

function backupFilePath(): string {
  return path.join(app.getPath('userData'), 'system-proxy-backup.json')
}

function readValue(name: string): string | null {
  try {
    const out = execFileSync('reg', ['query', REG_KEY, '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    })
    const match = out.match(new RegExp(`${name}\\s+REG_\\w+\\s+(.*)`))
    return match ? match[1].trim() : null
  } catch {
    return null
  }
}

function setValue(name: string, type: 'REG_SZ' | 'REG_DWORD', value: string): void {
  execFileSync('reg', ['add', REG_KEY, '/v', name, '/t', type, '/d', value, '/f'], {
    windowsHide: true,
    timeout: 5000,
  })
}

function deleteValue(name: string): void {
  try {
    execFileSync('reg', ['delete', REG_KEY, '/v', name, '/f'], {
      windowsHide: true,
      timeout: 5000,
    })
  } catch {
    // value does not exist
  }
}

/** 通知 WinINET 立即刷新系统代理设置（浏览器无需重启即可生效） */
function notifySystem(): void {
  const script = [
    "$sig='[DllImport(\"wininet.dll\", SetLastError=true)] public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);'",
    'Add-Type -MemberDefinition $sig -Name WinINet -Namespace Native | Out-Null',
    '[Native.WinINet]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) | Out-Null',
    '[Native.WinINet]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) | Out-Null',
  ].join('; ')
  try {
    execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 8000,
    })
  } catch {
    // 刷新失败不影响注册表已写入的设置
  }
}

function saveBackupIfNeeded(): void {
  const file = backupFilePath()
  if (fs.existsSync(file)) return
  const backup: ProxyBackup = {
    proxyEnable: readValue('ProxyEnable'),
    proxyServer: readValue('ProxyServer'),
    proxyOverride: readValue('ProxyOverride'),
    autoConfigUrl: readValue('AutoConfigURL'),
    createdAt: Date.now(),
  }
  fs.writeFileSync(file, JSON.stringify(backup, null, 2), 'utf-8')
}

/** 从 http://127.0.0.1:7890 中取出 Windows 需要的 host:port */
function toWindowsProxyServer(raw: string): { server?: string; error?: string } {
  let value = (raw || '').trim()
  if (!value) return { error: '代理地址不能为空' }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `http://${value}`
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return { error: '代理地址格式不正确，例如 http://127.0.0.1:7890' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: '系统代理仅支持 HTTP / HTTPS 地址（不支持 SOCKS）' }
  }
  if (!parsed.hostname) return { error: '代理地址缺少主机名' }
  if (!parsed.port) return { error: '代理地址缺少端口，例如 http://127.0.0.1:7890' }
  return { server: `${parsed.hostname}:${parsed.port}` }
}

/**
 * 设置 Windows 系统代理（当前用户）。
 * 首次启用时会备份原有的代理配置，供关闭时恢复。
 */
export function applySystemProxy(proxyUrl: string): { success: boolean; message?: string } {
  const { server, error } = toWindowsProxyServer(proxyUrl)
  if (!server) return { success: false, message: error }

  try {
    saveBackupIfNeeded()
    setValue('ProxyEnable', 'REG_DWORD', '1')
    setValue('ProxyServer', 'REG_SZ', server)
    setValue('ProxyOverride', 'REG_SZ', '<local>')
    // 若存在 PAC 脚本会覆盖手动代理，启用期间先移除（备份中已保存）
    deleteValue('AutoConfigURL')
    notifySystem()
    return { success: true, message: `系统代理已开启：${server}` }
  } catch (e) {
    return { success: false, message: `写入系统代理失败：${(e as Error).message}` }
  }
}

/** 恢复启用前的系统代理设置 */
export function restoreSystemProxy(): boolean {
  const file = backupFilePath()
  if (!fs.existsSync(file)) return true

  try {
    const backup = JSON.parse(fs.readFileSync(file, 'utf-8')) as ProxyBackup
    if (backup.proxyEnable === null) deleteValue('ProxyEnable')
    else setValue('ProxyEnable', 'REG_DWORD', backup.proxyEnable)

    if (backup.proxyServer === null) deleteValue('ProxyServer')
    else setValue('ProxyServer', 'REG_SZ', backup.proxyServer)

    if (backup.proxyOverride === null) deleteValue('ProxyOverride')
    else setValue('ProxyOverride', 'REG_SZ', backup.proxyOverride)

    if (backup.autoConfigUrl === null) deleteValue('AutoConfigURL')
    else setValue('AutoConfigURL', 'REG_SZ', backup.autoConfigUrl)

    notifySystem()
    fs.unlinkSync(file)
    return true
  } catch (e) {
    console.error('Failed to restore system proxy:', e)
    return false
  }
}
