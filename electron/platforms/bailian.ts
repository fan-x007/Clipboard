import * as https from 'https'
import * as crypto from 'crypto'
import { BalanceData } from '../tokenStore'
import { getProxyAgent } from '../proxy'

const PLATFORM_ID = 'bailian'
const PLATFORM_NAME = '阿里云百炼'
const API_HOST = 'business.aliyuncs.com'
const API_VERSION = '2017-12-14'

function hmac(type: string, key: string | Buffer, content: string): Buffer {
  return crypto.createHmac(type, key).update(content, 'utf8').digest()
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str)
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A')
}

// Generic signed GET helper for BssOpenApi (business.aliyuncs.com)
function aliyunSignedGet(
  action: string,
  accessKeyId: string,
  accessKeySecret: string,
  extraParams: Record<string, string> = {},
): Promise<any> {
  return new Promise((resolve, reject) => {
    const timestamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z')

    const params: Record<string, string> = {
      Format: 'JSON',
      Version: API_VERSION,
      AccessKeyId: accessKeyId,
      SignatureMethod: 'HMAC-SHA1',
      Timestamp: timestamp,
      SignatureVersion: '1.0',
      SignatureNonce: crypto.randomBytes(16).toString('hex'),
      Action: action,
      ...extraParams,
    }

    const sortedKeys = Object.keys(params).sort()

    const canonicalizedQueryString = sortedKeys
      .map(key => `${encodeRfc3986(key)}=${encodeRfc3986(params[key])}`)
      .join('&')

    const stringToSign = `GET&${encodeRfc3986('/')}&${encodeRfc3986(canonicalizedQueryString)}`

    const signature = hmac('sha1', accessKeySecret + '&', stringToSign).toString('base64')

    const queryString = sortedKeys
      .map(key => `${encodeRfc3986(key)}=${encodeRfc3986(params[key])}`)
      .join('&')

    const fullPath = `/?${queryString}&Signature=${encodeRfc3986(signature)}`

    const options = {
      hostname: API_HOST,
      path: fullPath,
      method: 'GET',
      timeout: 10000,
      agent: getProxyAgent(),
    }

    const req = https.request(options, (res) => {
      let data = ''

      res.on('data', (chunk) => {
        data += chunk
      })

      res.on('end', () => {
        try {
          const result = JSON.parse(data)

          if (res.statusCode === 200 && result.Success === true) {
            resolve(result)
          } else {
            const errorCode = result.Code || result.code || 'Unknown'
            const errorMsg = result.Message || result.message || result.RequestId || data

            if (
              errorCode === 'InvalidAccessKeyId.NotFound' ||
              errorCode === 'SignatureDoesNotMatch' ||
              errorCode === 'IncompleteSignature' ||
              errorCode === 'InvalidAccessKeyId' ||
              res.statusCode === 401 ||
              res.statusCode === 403
            ) {
              reject(new Error(`AccessKey 无效 (${errorCode})，请检查 AccessKey ID 和 Secret 是否正确`))
            } else if (errorCode === 'Forbidden' || errorCode === 'NoPermission') {
              reject(new Error('权限不足，请确保该 AccessKey 拥有查询账户余额的权限'))
            } else {
              reject(new Error(`请求失败 (${errorCode}): ${errorMsg}`))
            }
          }
        } catch (e) {
          reject(new Error(`解析响应失败: ${(e as Error).message}`))
        }
      })
    })

    req.on('error', (e) => {
      reject(new Error(`网络错误: ${e.message}`))
    })

    req.on('timeout', () => {
      req.destroy()
      reject(new Error('请求超时，请检查网络连接'))
    })

    req.end()
  })
}

const adapter = {
  id: PLATFORM_ID,
  name: PLATFORM_NAME,
  description: '阿里云百炼大模型平台（查询阿里云账户余额）',
  website: 'https://bailian.console.aliyun.com/#/api-key',
  rechargeUrl: 'https://billing-cost.console.aliyun.com/fortune/fund-management/recharge',
  currency: 'CNY',
  credentialType: 'aliyun_accesskey',
  credentialHint: '需要阿里云 AccessKey ID 和 AccessKey Secret',
  isTokenQuota: false,
  note: '注意：请使用阿里云 AccessKey（而非 DashScope API Key）来查询账户余额',

  async getBalance(apiKey: string): Promise<BalanceData> {
    const parts = apiKey.split('|')
    if (parts.length !== 2) {
      throw new Error('凭证格式错误，请同时输入 AccessKey ID 和 AccessKey Secret')
    }

    const accessKeyId = parts[0].trim()
    const accessKeySecret = parts[1].trim()

    if (!accessKeyId || !accessKeySecret) {
      throw new Error('AccessKey ID 和 AccessKey Secret 不能为空')
    }

    // 1) Account balance
    const balRes = await aliyunSignedGet('QueryAccountBalance', accessKeyId, accessKeySecret)
    const dataObj = balRes.Data || {}
    const availableAmount = parseFloat(dataObj.AvailableAmount || 0)
    const availableCashAmount = parseFloat(dataObj.AvailableCashAmount || 0)
    const creditAmount = parseFloat(dataObj.CreditAmount || 0)
    const mybankCreditAmount = parseFloat(dataObj.MybankCreditAmount || 0)

    // 2) Cash coupons — gracefully tolerate missing permission (bss:DescribeCoupons)
    let couponBalance = 0
    try {
      const coupRes = await aliyunSignedGet('QueryCashCoupons', accessKeyId, accessKeySecret, {
        EffectiveOrNot: 'true',
      })
      const coupons: any[] = coupRes.Data?.CashCoupon || []
      couponBalance = coupons
        .filter((c: any) => c.Status === 'Available')
        .reduce((sum: number, c: any) => sum + parseFloat(c.Balance || 0), 0)
    } catch {
      // If the coupon call fails (permission denied / API unavailable),
      // keep couponBalance at 0 — the main balance is still valid.
      couponBalance = 0
    }

    return {
      isAvailable: availableAmount > 0,
      currency: 'CNY',
      totalBalance: availableAmount,
      grantedBalance: creditAmount + mybankCreditAmount,
      toppedUpBalance: availableCashAmount,
      couponBalance,
    }
  },
}

export default adapter
