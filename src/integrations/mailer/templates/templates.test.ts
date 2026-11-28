import { describe, expect, it } from 'bun:test'
import { escapeHtml, renderEmailTemplate } from './index'

describe('email templates', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;')
  })

  it('never renders customer-supplied markup in a contact reply', () => {
    const email = renderEmailTemplate('contact_reply', {
      customerName: '<img src=x onerror=alert(1)>',
      subject: 'Trip <b>question</b>',
      replyMessage: 'Thanks!\nSee you soon',
      originalMessage: '<a href="https://phish.example">Click here</a>',
    })
    expect(email.html).not.toContain('<img src=x')
    expect(email.html).not.toContain('<a href="https://phish.example">')
    expect(email.html).toContain('&lt;a href=&quot;https://phish.example&quot;&gt;')
    expect(email.html).toContain('Thanks!<br/>See you soon')
    expect(email.text).toContain('<img src=x onerror=alert(1)>')
  })
})
