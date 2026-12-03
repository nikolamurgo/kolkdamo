/** The text field used across forms: grey fill, green focus ring, red border when invalid. */
export function inputClass(invalid = false): string {
  return [
    'h-12 rounded-[14px] border-[1.5px] bg-[#fafafa] px-3.5 text-base font-semibold text-ink outline-none placeholder:font-medium placeholder:text-[#a1a1aa] focus:border-brand focus:ring-4 focus:ring-[#d1fae5]',
    invalid ? 'border-due' : 'border-[#d4d4d8]',
  ].join(' ')
}
