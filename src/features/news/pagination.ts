export function newsPageNumber(value: string | string[] | null | undefined) {
  return typeof value === 'string' && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : 1;
}

export function newsDetailHref(href: string, page?: number) {
  if (!page || !/^\/(zh-Hant|zh-Hans|en|ja|ko)\/news\/[^/?#]+$/.test(href)) return href;
  return `${href}?fromPage=${page}`;
}
