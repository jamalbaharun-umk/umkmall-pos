import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * @umkmall/ui's tokens.css gives `--radius-xs`, `--radius-2xl` and `--radius-3xl` unitless numbers (24, not 24px) for
 * its own calc(). Tailwind's `rounded-2xl` and the library Dialog's `rounded-t-2xl` read that variable unless app.css
 * sets the step inline, and then every such card and sheet draws square corners. This fails a step that goes missing.
 */
const css = readFileSync(join(__dirname, 'app.css'), 'utf8')
const theme = css.slice(css.indexOf('@theme inline {'), css.indexOf('\n}', css.indexOf('@theme inline {')))

describe('radius steps the library shadows are set inline with a unit', () => {
  for (const step of ['xs', '2xl', '3xl'])
    it(`--radius-${step}`, () => {
      expect(theme).toMatch(new RegExp(`--radius-${step}: [0-9.]+rem;`))
    })
})
