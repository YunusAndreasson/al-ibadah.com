// These articles appear in multiple sections with identical prose. Keep
// both routes available to readers and nominate one address for indexing.
const preferred: Record<string, string> = {
  '/vallfard/al-mawaqit/fel-som-begas-nar-man-gar-in-iihramfor-pilgrimsfar/':
    '/vallfard/ihram-och-avsikten-infor-vallfarden/fel-som-begas-nar-man-gar-in-iihramfor-pilgrimsfar/',
  '/vallfard/kladerna-under-ihram/kladerna-under-vallfard-anledningen-till-att-de-ar/':
    '/vallfard/kladerna-under-ihram/kladerna-under-vallfarden-anledningen-till-att-de-/',
  '/vallfard/natten-i-mina/utfor-i-okunnighet-en-forbjuden-handling/':
    '/vallfard/forbjudna-saker-under-ihram/utfor-i-okunnighet-en-forbjuden-handling/',
  '/bon/mosken/be-nar-imamen-befinner-sig-pa-talarstolen/':
    '/bon/fredagsbonen/be-nar-imamen-befinner-sig-pa-talarstolen/',
  '/bon/mosken/kopa-en-kyrka-och-anvanda-den-som-mokse/':
    '/bon/mosken/kopa-en-kyrka-och-anvanda-den-som-moske/',
  '/bon/bonen-i-forsamlingen/behov-av-att-se-imamen/':
    '/bon/att-vara-imam-och-bon-bakom-en-imam/behov-av-att-se-imamen/',
  '/bon/att-vara-imam-och-bon-bakom-en-imam/ber-en-icke-obligatorisk-bon-och-leder-en-som-ber-/':
    '/bon/att-vara-imam-och-bon-bakom-en-imam/ber-en-icke-obligatorisk-bon-och-leder-nagon-som-b/',
  '/bon/bonen-i-forsamlingen/rader-mannen-att-be-i-mosken/':
    '/bon/bonen-i-forsamlingen/kvinna-som-rader-sin-man-till-att-borja-be-i-moske/',
  '/renhet/blandade-utlatanden/sova-nar-man-ar-oren-efter-intim-samvaro/':
    '/renhet/ghusl/sova-nar-man-ar-oren-efter-intim-samvaro/',
  '/renhet/stryka-over-sockar/tunna-sockar-stryka-over-dem/':
    '/renhet/stryka-over-sockar/stryka-over-tunna-sockar/',
  '/renhet/blodning-efter-graviditeten/ingen-definierad-kortaste-period-for-blodningar-ef/':
    '/renhet/blodning-efter-graviditeten/perioden-for-blodningar-efter-graviditeten/',
  '/renhet/blodning-efter-graviditeten/missfall-i-olika-perioder-under-graviditeten/':
    '/renhet/blodning-efter-graviditeten/missfall-under-graviditetens-olika-perioder/',
}

export function pagePath(href: string) {
  const end = href.search(/[?#]/)
  const path = end < 0 ? href : href.slice(0, end)
  if (
    !/^\/(allmosa|biografier|blandat|bon|fasta|om|renhet|termer|troslara|vallfard)(\/|$)/.test(
      path
    ) ||
    path.includes('.')
  )
    return href
  const directory = path.endsWith('/') ? path : `${path}/`
  return (preferred[directory] ?? directory) + href.slice(path.length)
}
