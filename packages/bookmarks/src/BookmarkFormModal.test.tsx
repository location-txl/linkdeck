import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { installChromeMock, scriptingExecuteScript } from '@linkdeck/test-utils'
import { BookmarkFormModal } from './BookmarkFormModal'
import { AI_SETTINGS_KEY } from './ai-tags/ai-tags'

const draft = { title: '教程', url: 'https://example.com/first', tagIds: ['manual'], newTagNames: [] }
const tags = ['manual', 'React'].map((name) => ({ id: name, name, pinned: false, createdAt: 1, updatedAt: 1 }))
const response = (names: string[]) => Response.json({ choices: [{ message: { content: JSON.stringify(names) } }] })
beforeEach(async () => {
  installChromeMock()
  await chrome.storage.local.set({ [AI_SETTINGS_KEY]: { enabled: true, baseUrl: 'https://model.example/v1', model: 'model', apiKey: '' } })
  await chrome.permissions.request({ origins: ['https://model.example/*'] })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('保留手选标签，复用同名已有标签，只提交用户留下的新标签', async () => {
  scriptingExecuteScript.mockResolvedValue([{ result: '页面摘要' }])
  const fetchMock = vi.fn().mockResolvedValue(response(['react', '前端', '教程']))
  vi.stubGlobal('fetch', fetchMock)
  const onSave = vi.fn()
  render(<BookmarkFormModal mode="create" initial={draft} tabId={42} tags={tags} onClose={vi.fn()} onSave={onSave} />)
  fireEvent.click(await screen.findByRole('button', { name: '移除新标签 教程' }))
  expect(fetchMock.mock.calls[0][1].body).toContain('页面摘要')
  fireEvent.click(screen.getByRole('button', { name: '添加网站' }))
  expect(onSave).toHaveBeenCalledWith({ ...draft, tagIds: ['manual', 'React'], newTagNames: ['前端'] })
})

it('更换网址后忽略旧请求，即使旧接口最后才回复', async () => {
  let finishStale!: (response: Response) => void
  const stale = new Promise<Response>((resolve) => { finishStale = resolve })
  const fetchMock = vi.fn().mockReturnValueOnce(stale).mockResolvedValueOnce(response(['新网址']))
  vi.stubGlobal('fetch', fetchMock)
  render(<BookmarkFormModal mode="create" initial={draft} tags={tags} onSave={vi.fn()} onClose={vi.fn()} />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  const url = screen.getByLabelText('网址')
  fireEvent.change(url, { target: { value: 'https://example.com/second' } })
  fireEvent.blur(url)
  await screen.findByRole('button', { name: '移除新标签 新网址' })
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true)
  finishStale(response(['旧网址']))
  await stale
  expect(screen.queryByText('旧网址')).toBeNull()
  expect(screen.getByText('manual')).toBeVisible()
})

it('生成失败时仍可保存，也能手动重试', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('', { status: 401 })).mockResolvedValueOnce(response([]))
  vi.stubGlobal('fetch', fetchMock)
  const onSave = vi.fn()
  render(<BookmarkFormModal mode="create" initial={draft} tags={tags} onClose={vi.fn()} onSave={onSave} />)
  fireEvent.click(await screen.findByRole('button', { name: '重试' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByRole('button', { name: '添加网站' }))
  expect(onSave).toHaveBeenCalledWith(draft)
})

it('生成期间允许保存，关闭表单会终止请求', async () => {
  const fetchMock = vi.fn().mockReturnValue(new Promise(() => {}))
  vi.stubGlobal('fetch', fetchMock)
  const onSave = vi.fn()
  const modal = render(<BookmarkFormModal mode="create" initial={draft} tags={tags} onClose={vi.fn()} onSave={onSave} />)
  await screen.findByText('正在生成标签…')
  fireEvent.click(screen.getByRole('button', { name: '添加网站' }))
  expect(onSave).toHaveBeenCalledWith(draft)
  modal.unmount()
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true)
})
