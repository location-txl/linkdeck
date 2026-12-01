import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { installChromeMock, permissionsRequest } from '@linkdeck/test-utils'
import { AiTagSettingsPanel } from './AiTagSettings'
import { AI_SETTINGS_KEY, readAiSettings } from './ai-tags'

beforeEach(() => installChromeMock())
afterEach(cleanup)

it('明确授权后才启用，本机保存接口设置和密钥', async () => {
  render(<AiTagSettingsPanel />)
  const checkbox = screen.getByRole('checkbox')
  await waitFor(() => expect(checkbox).toBeEnabled())
  fireEvent.click(checkbox)
  fireEvent.change(screen.getByLabelText('接口基础地址'), { target: { value: 'https://ai.example/v1' } })
  fireEvent.change(screen.getByLabelText('模型名'), { target: { value: 'test' } })
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'test-secret' } })
  const save = screen.getByRole('button', { name: '保存 AI 设置' })
  permissionsRequest.mockResolvedValueOnce(false)
  fireEvent.click(save)
  await screen.findByText('需要接口域名权限才能生成标签。')
  expect(await readAiSettings()).toBeUndefined()
  fireEvent.click(save)
  await screen.findByText('AI 标签设置已保存。')
  expect(permissionsRequest).toHaveBeenCalledWith({ origins: ['https://ai.example/*'] })
  expect(await readAiSettings()).toMatchObject({ enabled: true, apiKey: 'test-secret' })
  expect((await chrome.storage.sync.get(null))[AI_SETTINGS_KEY]).toBeUndefined()
  fireEvent.click(checkbox)
  fireEvent.click(save)
  await waitFor(async () => expect((await readAiSettings())?.enabled).toBe(false))
})
