import fs from 'fs'
import path from 'path'
import { getOpenApiSpec } from '@/shared/openapi'
import '@/modules/session/session.schemas'
import '@/modules/customer/customer.schemas'
import '@/modules/admin/admin.schemas'
import '@/modules/destinations/destinations.schemas'
import '@/modules/themes/themes.schemas'
import '@/modules/packages/packages.schemas'
import '@/modules/settings/settings.schemas'

const spec = getOpenApiSpec()
const outputPath = path.resolve(__dirname, '../../openapi.json')
fs.writeFileSync(outputPath, JSON.stringify(spec, null, 2), 'utf8')
