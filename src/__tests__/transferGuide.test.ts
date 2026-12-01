import { enableAutoUnmount, mount } from '@vue/test-utils'
import { Storage } from 'happy-dom'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import HomePage from '@/views/home/HomePage.vue'

enableAutoUnmount(afterEach)

async function openHome(path = '/') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:peerId?', component: HomePage }],
  })
  await router.push(path)
  return mount(HomePage, {
    attachTo: document.body,
    global: { plugins: [createPinia(), router], stubs: { QrcodeStream: true } },
  })
}

describe('home transfer guide', () => {
  beforeEach(() => vi.stubGlobal('localStorage', new Storage()))

  it('lets the visitor choose a role, remembers dismissal and offers help again', async () => {
    const home = await openHome()
    expect(home.get('dialog').element.open).toBe(true)
    await home.get('button[value="receive"]').trigger('click')
    expect(home.get('dialog').element.open).toBe(false)
    expect(home.get('[aria-pressed="true"]').text()).toBe('$ receive')
    expect(document.activeElement).toBe(
      home.get('[aria-pressed="true"]').element,
    )

    await home.get('[aria-haspopup="dialog"]').trigger('click')
    await home.get('button[value="send"]').trigger('click')
    expect(home.get('[aria-pressed="true"]').text()).toBe('$ send')
    home.unmount()

    const returning = await openHome()
    expect(returning.get('dialog').element.open).toBe(false)
    await returning.get('[aria-haspopup="dialog"]').trigger('click')
    expect(returning.get('dialog').element.open).toBe(true)
    await returning.get('dialog').trigger('cancel')
    expect(document.activeElement).toBe(
      returning.get('[aria-haspopup="dialog"]').element,
    )
  })

  it('lets a first-time sender follow a share link straight to the prefilled Send panel', async () => {
    const home = await openHome('/abcdefghijklmnopqrst')
    expect(home.get('dialog').element.open).toBe(false)
    expect(home.get('[aria-pressed="true"]').text()).toBe('$ send')
    expect(
      home.get<HTMLInputElement>('input[placeholder="enter share code..."]')
        .element.value,
    ).toBe('abcdefghijklmnopqrst')
  })
})
