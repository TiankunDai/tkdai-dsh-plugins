/**
 * Browser-half entry for the dsh-lmstudio-vision plugin — runs inside the dsh
 * web GUI. Registers the「LM Studio 视觉识别」settings section whose panel
 * configures the plugin and runs one-click recognition through the host API.
 */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the settings-surface SlotMap merge (the 'settings.section' entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { Panel } from './panel.tsx'

/** Required services (the slots facade must be up first). */
export const inject = ['slots']

/**
 * Register the settings section.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'lmstudio-vision',
    order: 30,
    label: 'LM Studio 视觉识别',
  }, Panel))
}
