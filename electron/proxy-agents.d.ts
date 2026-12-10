// 本项目的 tsconfig.electron 使用 "moduleResolution": "node"，
// 而 https-proxy-agent / socks-proxy-agent 仅提供 exports 映射下的类型，
// 这里补充最小声明以便通过类型检查（运行时行为由包本身提供）。
declare module 'https-proxy-agent' {
  import { Agent } from 'http'
  export class HttpsProxyAgent extends Agent {
    constructor(proxy: string | URL, options?: Record<string, unknown>)
  }
}

declare module 'socks-proxy-agent' {
  import { Agent } from 'http'
  export class SocksProxyAgent extends Agent {
    constructor(proxy: string | URL, options?: Record<string, unknown>)
  }
}
