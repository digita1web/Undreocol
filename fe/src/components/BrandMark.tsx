import symbol from '../assets/undreocol-symbol.svg'

/** UndreoCol symbol (undreocol_brand_kit/logo). */
export function BrandSymbol({ size = 40 }: { size?: number }) {
  return <img alt="" aria-hidden="true" className="brand-symbol" height={size} src={symbol} width={size} />
}

/** Wordmark as in the brand kit: "Undreo" in ink, "Col" in the brand green. */
export function BrandName() {
  return <>Undreo<span className="brand-col">Col</span></>
}
