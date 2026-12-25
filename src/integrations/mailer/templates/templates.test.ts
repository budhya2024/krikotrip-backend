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

  it('renders the vendor invitation with the set-password link as its only links', () => {
    const email = renderEmailTemplate('vendor_invitation', {
      vendorName: 'Coastal <Tours>',
      memberName: 'Asha',
      email: 'asha@coastal.example',
      portalUrl: 'https://vendor.example.com',
      inviteUrl: 'http://localhost:5175/accept-invite?token=abc&x=1',
      expiresAt: '2026-12-16T10:00:00.000Z',
    })
    expect(email.subject).toContain('Coastal <Tours>')
    expect(email.subject).toContain('Set your password')
    expect(email.html).toContain('>Set your password</a>')
    expect(email.html).toContain('asha@coastal.example')
    expect(email.html).toContain('sign in at https://vendor.example.com')
    expect(email.html).not.toContain('href="https://vendor.example.com"')
    expect(email.html.match(/<a href=/g)).toHaveLength(2)
    expect(email.text).toContain('Set your password: http://localhost:5175/accept-invite?token=abc&x=1')
    expect(email.html).toContain('Coastal &lt;Tours&gt;')
    expect(email.html).toContain('href="http://localhost:5175/accept-invite?token=abc&amp;x=1"')
    expect(email.text).toContain('http://localhost:5175/accept-invite?token=abc&x=1')
    expect(email.text).toContain('expires on')
  })

  it('tells an invitee who already has an account to use their existing password', () => {
    const email = renderEmailTemplate('vendor_invitation', {
      vendorName: 'Coastal Tours',
      memberName: 'Asha',
      email: 'asha@coastal.example',
      hasExistingAccount: true,
      inviteUrl: 'http://localhost:5175/accept-invite?token=abc',
    })
    expect(email.subject).toContain('added to the Coastal Tours partner portal')
    expect(email.html).toContain('>Join the partner portal</a>')
    expect(email.html).toContain('do not need a new password')
    expect(email.html).not.toContain('Set your password')
  })
})
