export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

const htmlEntities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

export const escapeHtml = (value: string | number): string =>
  String(value).replace(/[&<>"']/g, (character) => htmlEntities[character] ?? character)

const escapeMultiline = (value: string): string => escapeHtml(value).replace(/\n/g, '<br/>')

const renderBaseLayout = (title: string, bodyContent: string): string => {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 0; }
    .container { max-width: 600px; margin: 30px auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.05); }
    .header { background-color: #2563eb; padding: 24px 32px; text-align: left; }
    .header h1 { color: #ffffff; font-size: 20px; font-weight: 700; margin: 0; letter-spacing: -0.5px; }
    .content { padding: 32px; font-size: 15px; line-height: 1.6; }
    .card { background-color: #f1f5f9; border-radius: 6px; padding: 16px 20px; margin: 20px 0; border-left: 4px solid #2563eb; }
    .card-row { display: flex; justify-content: space-between; margin-bottom: 8px; }
    .footer { background-color: #f8fafc; padding: 20px 32px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
    .btn { display: inline-block; padding: 12px 24px; background-color: #2563eb; color: #ffffff !important; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px; margin-top: 16px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>KrikoTrip</h1>
    </div>
    <div class="content">
      ${bodyContent}
    </div>
    <div class="footer">
      <p>&copy; ${new Date().getFullYear()} KrikoTrip Travel. All rights reserved.</p>
      <p>Luxury travel curation, customized itineraries, and seamless adventures across India.</p>
    </div>
  </div>
</body>
</html>`
}

interface VendorTripDetails {
  vendorName: string
  reference: string
  destination: string | null
  travelDate: string | null
  travellers: string | null
  durationLabel: string | null
  portalUrl: string
}

const optionalText = (value: unknown): string | null => (value ? String(value) : null)

const vendorTripDetails = (payload: Record<string, unknown>): VendorTripDetails => ({
  vendorName: String(payload.vendorName || 'Partner'),
  reference: String(payload.enquiryReference || ''),
  destination: optionalText(payload.destinationName),
  travelDate: optionalText(payload.travelDate),
  travellers: optionalText(payload.travellers),
  durationLabel: optionalText(payload.durationLabel),
  portalUrl: String(payload.portalUrl || ''),
})

const tripFacts = (trip: VendorTripDetails): Array<[string, string]> => {
  const facts: Array<[string, string | null]> = [
    ['Reference', trip.reference],
    ['Destination', trip.destination],
    ['Travel date', trip.travelDate],
    ['Travellers', trip.travellers],
    ['Duration', trip.durationLabel],
  ]
  return facts.flatMap(([label, value]): Array<[string, string]> => (value ? [[label, value]] : []))
}

const renderTripCard = (trip: VendorTripDetails): string =>
  `<div class="card">${tripFacts(trip)
    .map(([label, value]) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`)
    .join('')}</div>`

const tripTextLines = (trip: VendorTripDetails): string[] => tripFacts(trip).map(([label, value]) => `${label}: ${value}`)

export const renderEmailTemplate = (
  template: string,
  payload: Record<string, unknown>,
): RenderedEmail => {
  switch (template) {
    case 'enquiry_received_customer': {
      const ref = String(payload.enquiryReference || 'Pending')
      const name = String(payload.customerName || 'Valued Traveler')
      const destination = payload.destinationName ? String(payload.destinationName) : null
      const travellers = payload.travellers ? Number(payload.travellers) : null
      const travelDate = payload.travelDate ? String(payload.travelDate) : null
      const siteUrl = String(payload.siteUrl || 'https://krikotrip.com')

      const subject = `[KrikoTrip] We received your travel enquiry (${ref})`
      const html = renderBaseLayout(
        subject,
        `
        <p>Dear <strong>${escapeHtml(name)}</strong>,</p>
        <p>Thank you for reaching out to KrikoTrip! We have received your travel enquiry and our destination specialists are already working on crafting your custom itinerary.</p>
        <div class="card">
          <p><strong>Enquiry Reference:</strong> ${escapeHtml(ref)}</p>
          ${destination ? `<p><strong>Destination:</strong> ${escapeHtml(destination)}</p>` : ''}
          ${travellers ? `<p><strong>Travelers:</strong> ${escapeHtml(travellers)}</p>` : ''}
          ${travelDate ? `<p><strong>Expected Travel Date:</strong> ${escapeHtml(travelDate)}</p>` : ''}
        </div>
        <p>A member of our travel concierge team will contact you shortly with personalized options and pricing.</p>
        <p><a href="${escapeHtml(siteUrl)}" class="btn">Visit KrikoTrip</a></p>
        `,
      )
      const text = `Dear ${name},\n\nThank you for reaching out to KrikoTrip! We received your travel enquiry (${ref}).\n${destination ? `Destination: ${destination}\n` : ''}${travellers ? `Travelers: ${travellers}\n` : ''}\nOur team will contact you shortly with custom itinerary details.\n\nBest regards,\nKrikoTrip Team`
      return { subject, html, text }
    }

    case 'enquiry_received_admin': {
      const ref = String(payload.enquiryReference || 'Pending')
      const customerName = String(payload.customerName || 'Guest')
      const customerEmail = String(payload.customerEmail || 'Not provided')
      const customerPhone = payload.customerPhone ? String(payload.customerPhone) : null
      const destination = payload.destinationName ? String(payload.destinationName) : null

      const subject = `[Admin Alert] New Enquiry Received: ${ref}`
      const html = renderBaseLayout(
        subject,
        `
        <p>A new customer travel enquiry has been submitted on the KrikoTrip platform.</p>
        <div class="card">
          <p><strong>Reference:</strong> ${escapeHtml(ref)}</p>
          <p><strong>Customer Name:</strong> ${escapeHtml(customerName)}</p>
          <p><strong>Email:</strong> ${escapeHtml(customerEmail)}</p>
          ${customerPhone ? `<p><strong>Phone:</strong> ${escapeHtml(customerPhone)}</p>` : ''}
          ${destination ? `<p><strong>Destination:</strong> ${escapeHtml(destination)}</p>` : ''}
        </div>
        <p>Please log in to the KrikoTrip Super Admin portal to review, assign, or respond to this enquiry.</p>
        `,
      )
      const text = `New travel enquiry alert!\nReference: ${ref}\nCustomer: ${customerName} (${customerEmail})\n${destination ? `Destination: ${destination}\n` : ''}\nPlease review in Super Admin.`
      return { subject, html, text }
    }

    case 'booking_confirmed_customer': {
      const ref = String(payload.enquiryReference || 'Confirmed')
      const name = String(payload.customerName || 'Valued Traveler')
      const pkg = payload.packageName ? String(payload.packageName) : 'Custom Tour Package'
      const destination = payload.destinationName ? String(payload.destinationName) : null
      const price = payload.finalPriceFormatted ? String(payload.finalPriceFormatted) : null
      const travelDate = payload.travelDate ? String(payload.travelDate) : null

      const subject = `[KrikoTrip] Booking Confirmed! (${ref})`
      const html = renderBaseLayout(
        subject,
        `
        <p>Dear <strong>${escapeHtml(name)}</strong>,</p>
        <p>We are delighted to confirm your upcoming journey with KrikoTrip!</p>
        <div class="card">
          <p><strong>Booking Reference:</strong> ${escapeHtml(ref)}</p>
          <p><strong>Tour Package:</strong> ${escapeHtml(pkg)}</p>
          ${destination ? `<p><strong>Destination:</strong> ${escapeHtml(destination)}</p>` : ''}
          ${travelDate ? `<p><strong>Travel Date:</strong> ${escapeHtml(travelDate)}</p>` : ''}
          ${price ? `<p><strong>Confirmed Price:</strong> ${escapeHtml(price)}</p>` : ''}
        </div>
        <p>Your itinerary documents, driver vouchers, and hotel check-in details have been prepared. Please reach out if you have any questions before departure.</p>
        <p>Wishing you an unforgettable travel experience!</p>
        `,
      )
      const text = `Dear ${name},\n\nYour KrikoTrip tour booking (${ref}) is officially confirmed!\nPackage: ${pkg}\n${destination ? `Destination: ${destination}\n` : ''}${price ? `Price: ${price}\n` : ''}\nBest regards,\nKrikoTrip Team`
      return { subject, html, text }
    }

    case 'contact_reply': {
      const name = String(payload.customerName || 'Traveler')
      const querySubject = String(payload.subject || 'Your inquiry')
      const replyMessage = String(payload.replyMessage || '')
      const originalMessage = payload.originalMessage ? String(payload.originalMessage) : null

      const subject = `Re: ${querySubject}`
      const html = renderBaseLayout(
        subject,
        `
        <p>Dear <strong>${escapeHtml(name)}</strong>,</p>
        <p>${escapeMultiline(replyMessage)}</p>
        ${originalMessage ? `<div class="card"><p><em>Your previous message:</em></p><p>${escapeMultiline(originalMessage)}</p></div>` : ''}
        <p>Feel free to reply directly to this email if you need any additional assistance.</p>
        <p>Warm regards,<br/>KrikoTrip Support</p>
        `,
      )
      const text = `Dear ${name},\n\n${replyMessage}\n\nWarm regards,\nKrikoTrip Support`
      return { subject, html, text }
    }

    case 'auth_code': {
      const name = String(payload.name || 'Traveler')
      const code = String(payload.code || '')
      const minutes = Number(payload.expiresInMinutes || 10)
      const purposeText: Record<string, string> = {
        sign_in: 'sign in to your KrikoTrip account',
        verify_email: 'verify your email address',
        reset_password: 'reset your KrikoTrip password',
      }
      const action = purposeText[String(payload.purpose)] ?? 'continue'
      const subject = `[KrikoTrip] Your code is ${code}`
      const html = renderBaseLayout(
        subject,
        `
        <p>Hi <strong>${escapeHtml(name)}</strong>,</p>
        <p>Use this code to ${escapeHtml(action)}:</p>
        <div class="card"><p style="font-size:28px;letter-spacing:6px;font-weight:700;margin:0">${escapeHtml(code)}</p></div>
        <p>The code expires in ${escapeHtml(minutes)} minutes. If you did not request it, you can ignore this email.</p>
        `,
      )
      const text = `Hi ${name},\n\nUse this code to ${action}: ${code}\n\nThe code expires in ${minutes} minutes. If you did not request it, you can ignore this email.`
      return { subject, html, text }
    }

    case 'vendor_invitation': {
      const vendorName = String(payload.vendorName || 'your company')
      const memberName = String(payload.memberName || 'Partner')
      const inviteUrl = String(payload.inviteUrl || '')
      const loginEmail = payload.email ? String(payload.email) : null
      const portalUrl = payload.portalUrl ? String(payload.portalUrl) : null
      const hasExistingAccount = payload.hasExistingAccount === true
      const expiresAt = payload.expiresAt ? new Date(String(payload.expiresAt)) : null
      const expiryText = expiresAt && !Number.isNaN(expiresAt.getTime())
        ? expiresAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
        : null
      const emailSuffix = loginEmail ? ` (${loginEmail})` : ''
      const portalName = portalUrl ?? 'the KrikoTrip partner portal'
      const buttonLabel = hasExistingAccount ? 'Join the partner portal' : 'Set your password'
      const intro = hasExistingAccount
        ? `KrikoTrip has added you to the ${vendorName} partner portal. Your email${emailSuffix} already has a KrikoTrip account, so you do not need a new password.`
        : `KrikoTrip has created a partner portal account for ${vendorName}. Your account does not have a password yet. Set one now to start receiving and managing leads.`
      const steps = hasExistingAccount
        ? [
            `Click ${buttonLabel}.`,
            'Enter the password you already use for KrikoTrip, then click Sign In and Join.',
            `Next time, sign in at ${portalName} with your email${emailSuffix} and that same password.`,
          ]
        : [
            `Click ${buttonLabel}.`,
            'Enter your name and choose a password (at least 8 characters), then click Set Password and Sign In.',
            `Next time, sign in at ${portalName} with your email${emailSuffix} and that password.`,
          ]
      const expiryNote = expiryText
        ? `This link works once and expires on ${expiryText} (IST). If it has expired, ask KrikoTrip to send you a new one.`
        : 'This link works once. If it has expired, ask KrikoTrip to send you a new one.'

      const subject = hasExistingAccount
        ? `[KrikoTrip] You have been added to the ${vendorName} partner portal`
        : `[KrikoTrip] Set your password for the ${vendorName} partner portal`
      const html = renderBaseLayout(
        subject,
        `
        <p>Hi <strong>${escapeHtml(memberName)}</strong>,</p>
        <p>${escapeHtml(intro)}</p>
        <p><a href="${escapeHtml(inviteUrl)}" class="btn">${buttonLabel}</a></p>
        <div class="card">
          <p style="margin:0 0 8px;font-weight:600;">How it works</p>
          <ol style="margin:0;padding-left:20px;">
            ${steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}
          </ol>
        </div>
        <p>${escapeHtml(expiryNote)}</p>
        <p style="font-size:13px;color:#64748b;">Button not working? Copy this link into your browser:<br><a href="${escapeHtml(inviteUrl)}">${escapeHtml(inviteUrl)}</a></p>
        <p style="font-size:13px;color:#64748b;">If you were not expecting this email, you can ignore it.</p>
        `,
      )
      const text = [
        `Hi ${memberName},`,
        '',
        intro,
        '',
        `${buttonLabel}: ${inviteUrl}`,
        '',
        'How it works:',
        ...steps.map((step, index) => `${index + 1}. ${step}`),
        '',
        expiryNote,
        '',
        'If you were not expecting this email, you can ignore it.',
      ].join('\n')
      return { subject, html, text }
    }

    case 'payment_received_customer': {
      const name = String(payload.customerName || 'Traveller')
      const ref = String(payload.enquiryReference || '')
      const receipt = String(payload.receiptNumber || '')
      const amount = String(payload.amountFormatted || '')
      const method = String(payload.methodLabel || '')
      const receivedBy = String(payload.receivedBy || 'KrikoTrip')
      const receivedOn = String(payload.receivedOn || '')
      const balance = payload.balanceFormatted ? String(payload.balanceFormatted) : null

      const subject = `[KrikoTrip] Payment received ${amount} (${receipt})`
      const html = renderBaseLayout(
        subject,
        `
        <p>Dear <strong>${escapeHtml(name)}</strong>,</p>
        <p>We have received your payment for booking <strong>${escapeHtml(ref)}</strong>. Thank you!</p>
        <div class="card">
          <p><strong>Receipt number:</strong> ${escapeHtml(receipt)}</p>
          <p><strong>Amount:</strong> ${escapeHtml(amount)}</p>
          <p><strong>Paid by:</strong> ${escapeHtml(method)}</p>
          <p><strong>Received by:</strong> ${escapeHtml(receivedBy)}</p>
          <p><strong>Date:</strong> ${escapeHtml(receivedOn)}</p>
          ${balance ? `<p><strong>Balance due:</strong> ${escapeHtml(balance)}</p>` : ''}
        </div>
        <p>Keep this email as your receipt. You can also see every payment in the Bookings tab of your KrikoTrip account.</p>
        `,
      )
      const text = `Dear ${name},\n\nWe have received your payment for booking ${ref}.\nReceipt: ${receipt}\nAmount: ${amount}\nPaid by: ${method}\nReceived by: ${receivedBy}\nDate: ${receivedOn}\n${balance ? `Balance due: ${balance}\n` : ''}\nThank you,\nKrikoTrip Team`
      return { subject, html, text }
    }

    case 'vendor_lead_offered': {
      const trip = vendorTripDetails(payload)
      const destinationLabel = trip.destination ? `${trip.destination} ` : ''
      const subject = `[KrikoTrip] New ${destinationLabel}lead ${trip.reference}`
      const intro = `A new ${destinationLabel}trip request is open to partners in your destination. The first partner to accept it gets the trip, and the guest contact details are shared once you accept.`
      const html = renderBaseLayout(
        subject,
        `
        <p>Hi <strong>${escapeHtml(trip.vendorName)}</strong>,</p>
        <p>${escapeHtml(intro)}</p>
        ${renderTripCard(trip)}
        <p><a href="${escapeHtml(trip.portalUrl)}" class="btn">Open the partner portal</a></p>
        `,
      )
      const text = [`Hi ${trip.vendorName},`, '', intro, '', ...tripTextLines(trip), '', `Open the partner portal: ${trip.portalUrl}`].join('\n')
      return { subject, html, text }
    }

    case 'vendor_lead_assigned': {
      const trip = vendorTripDetails(payload)
      const subject = `[KrikoTrip] Trip ${trip.reference} has been assigned to you`
      const intro = 'KrikoTrip has assigned this trip to you. The guest contact details are in the partner portal.'
      const html = renderBaseLayout(
        subject,
        `
        <p>Hi <strong>${escapeHtml(trip.vendorName)}</strong>,</p>
        <p>${escapeHtml(intro)}</p>
        ${renderTripCard(trip)}
        <p><a href="${escapeHtml(trip.portalUrl)}" class="btn">Open the partner portal</a></p>
        `,
      )
      const text = [`Hi ${trip.vendorName},`, '', intro, '', ...tripTextLines(trip), '', `Open the partner portal: ${trip.portalUrl}`].join('\n')
      return { subject, html, text }
    }

    case 'vendor_lead_removed': {
      const trip = vendorTripDetails(payload)
      const subject = `[KrikoTrip] Trip ${trip.reference} has been moved`
      const intro = 'KrikoTrip has moved this trip to another partner or taken it back. You no longer need to work on it.'
      const html = renderBaseLayout(
        subject,
        `
        <p>Hi <strong>${escapeHtml(trip.vendorName)}</strong>,</p>
        <p>${escapeHtml(intro)}</p>
        ${renderTripCard(trip)}
        <p>If you have questions, please contact KrikoTrip operations.</p>
        `,
      )
      const text = [`Hi ${trip.vendorName},`, '', intro, '', ...tripTextLines(trip)].join('\n')
      return { subject, html, text }
    }

    default: {
      const subject = `[KrikoTrip] Notification`
      const html = renderBaseLayout(subject, `<p>${escapeHtml(JSON.stringify(payload))}</p>`)
      const text = JSON.stringify(payload)
      return { subject, html, text }
    }
  }
}
