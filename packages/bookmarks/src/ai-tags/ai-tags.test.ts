import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installChromeMock } from '@linkdeck/test-utils'
import { modelEndpoint, suggestTags } from './ai-tags'

const settings = { enabled: true, baseUrl: 'http://localhost:1234/v1/', apiKey: 'test-only', model: 'test-model' }

beforeEach(async () => {
  installChromeMock()
  await chrome.permissions.request({ origins: ['http://localhost/*'] })
})
afterEach(() => vi.unstubAllGlobals())

it('只向已授权的接口发送筛选后的页面信息，并校验和去重标签', async () => {
  const content = JSON.stringify(['', 123, 'A'.repeat(25), ' React ', 'REACT', '前端', '文档', '多余'])
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content } }] }))
  vi.stubGlobal('fetch', fetchMock)
  const names = await suggestTags(settings, '教程', 'https://user:pass@example.com/docs?q=private#details', '页面摘要', ['前端'], new AbortController().signal)
  expect(names).toEqual(['React', '前端', '文档'])
  const [endpoint, init] = fetchMock.mock.calls[0]
  expect(endpoint).toBe('http://localhost:1234/v1/chat/completions')
  expect(init.headers.Authorization).toBe('Bearer test-only')
  expect(JSON.parse(JSON.parse(init.body).messages[1].content)).toEqual({ title: '教程', url: 'https://example.com/docs', description: '页面摘要', tags: ['前端'] })
})

it('接口权限撤销后不发送请求', async () => {
  await chrome.permissions.remove({ origins: ['http://localhost/*'] })
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  await expect(suggestTags(settings, '', 'example.com', '', [], new AbortController().signal)).rejects.toThrow('接口权限已撤销')
  expect(fetchMock).not.toHaveBeenCalled()
})

it('允许 HTTPS 远程接口和本机 HTTP，拒绝在地址里携带密钥', () => {
  expect(modelEndpoint('https://model.example/v1').origin).toBe('https://model.example/*')
  expect(() => modelEndpoint('http://model.example/v1')).toThrow()
  expect(() => modelEndpoint('https://model.example/v1?token=x')).toThrow()
})
