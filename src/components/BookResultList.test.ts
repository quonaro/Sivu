import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import BookResultList from './BookResultList.vue'

describe('BookResultList', () => {
  it('shows cover thumbnails, falls back for missing or broken covers and picks a result', async () => {
    const wrapper = mount(BookResultList, {
      props: {
        results: [
          {
            title: 'Идиот',
            author: 'Фёдор Достоевский',
            pages: 620,
            cover: 'https://covers.openlibrary.org/b/id/42-L.jpg',
            source: 'openlibrary',
          },
          { title: 'Без обложки', source: 'archive' },
        ],
      },
      global: { plugins: [i18n] },
    })

    const covers = wrapper.findAll('.scan__result-cover')
    expect(covers).toHaveLength(2)
    const img = covers[0].find('img')
    expect(img.attributes('src')).toBe('https://covers.openlibrary.org/b/id/42-M.jpg')
    expect(img.attributes('loading')).toBe('lazy')
    expect(covers[1].find('img').exists()).toBe(false)
    expect(covers[1].find('.icon').exists()).toBe(true)

    await img.trigger('error')
    expect(covers[0].find('img').exists()).toBe(false)
    expect(covers[0].find('.icon').exists()).toBe(true)

    await wrapper.findAll('.scan__result')[0].trigger('click')
    expect(wrapper.emitted('pick')?.[0]?.[0]).toMatchObject({ title: 'Идиот' })
  })
})
