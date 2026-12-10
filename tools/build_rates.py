"""Turn OCR output of a MoF subsistence-rate circular into the app's schedule JSON.

Usage:
  python3 build_rates.py OUT.json META.json OCR1.json [OCR2.json ...]

META.json: {"id", "title", "source", "url", "validFrom", "validTo", "fixAmounts": {"COUNTRY|Location": "1,234"}}
OCR*.json: output of ocr_table.py (one or more batches, merged by page name).
The fix tables below collect OCR typos seen so far; they are harmless for other years.
"""
import json, re, sys

FIX_COUNTRY = {
    'COTE D" IVOIRE': "COTE D'IVOIRE", "COTE D' IVOIRE": "COTE D'IVOIRE",
    'BOSNIA ~ HERZEGOVINA': 'BOSNIA - HERZEGOVINA', 'BOSNIA — HERZEGOVINA': 'BOSNIA - HERZEGOVINA', 'BOSNIA – HERZEGOVINA': 'BOSNIA - HERZEGOVINA',
    'UNITED ARAB ENIRATES': 'UNITED ARAB EMIRATES', 'LIBYAN': 'LIBYA', 'LICHTENSTEIN': 'LIECHTENSTEIN', 'ANDORA': 'ANDORRA',
    'FiJl': 'FIJI', 'KOREA, DEI. PEOPLE\'S REP.': "KOREA, DEM. PEOPLE'S REP.", 'NORTH. MACEDONIA, REPUBLIC OF': 'NORTH MACEDONIA, REPUBLIC OF',
    'CONGO, DEMOCRATIC REP': 'CONGO, DEMOCRATIC REP.',
}
FIX_CITY = {
    'Thilisi': 'Tbilisi', 'N‘djamena': "N'djamena", 'Bukavu,, Goma': 'Bukavu, Goma', 'Eisewhere': 'Elsewhere',
    'The Gaza Sirip': 'The Gaza Strip', 'Maracay and. Valencia': 'Maracay and Valencia', 'Vava"u': "Vava'u",
    'Nuku’Alofa': "Nuku'Alofa", 'Astana/ Nur- Sultan': 'Astana / Nur-Sultan', 'Constantinoupoli': 'Istanbul (Constantinoupoli)',
    'Smyrne': 'Izmir (Smyrne)', 'Minsk :': 'Minsk', 'Hanoi =': 'Hanoi', 'Durban.': 'Durban', 'Fast London': 'East London',
    'Cancun, Quintana Rao': 'Cancun, Quintana Roo', 'Washington D,C..': 'Washington D.C.', 'Cluj- Napoca, Sibiu': 'Cluj-Napoca, Sibiu',
    'Almati': 'Almaty',
}
FIX_CUR = {
    'Brunet Dollar': 'Brunei Dollar', 'Burundi France': 'Burundi Franc', 'France Congolais': 'Franc Congolais',
    'Queizal (és)': 'Quetzal (es)', 'Queizal (es)': 'Quetzal (es)', 'Guinean France': 'Guinean Franc', 'lragi Dinar': 'Iraqi Dinar',
    'Sudanese Potind': 'Sudanese Pound', 'E.C, Dollar': 'E.C. Dollar', 'E.G. Dollar': 'E.C. Dollar', 'E.C., Dollar': 'E.C. Dollar',
    '’ Euro': 'Euro', 'Euroa': 'Euro', 'U.A.E.. Dirham': 'U.A.E. Dirham', 'Mongo. Tugrik': 'Mongolian Tugrik',
    'Conv.. Mark': 'Conv. Mark', 'Comoros France': 'Comoros Franc', '{ranian Rial': 'Iranian Rial', 'Namibia Doilar': 'Namibia Dollar',
    'NLA. Gulder': 'N.A. Gulder', 'SOI! Dollar': 'SOI Dollar', 'Pound Sierling': 'Pound Sterling', 'T.T, Dollar': 'T.T. Dollar',
    'Lek(e)': 'Lek(e)',
}
ISO = {'Afghani':'AFN','Lek(e)':'ALL','Algerian Dinar':'DZD','Euro':'EUR','Kwanza':'AOA','E.C. Dollar':'XCD','Argentine Peso':'ARS','Armenian Dram':'AMD','N.A. Gulder':'ANG','Caribbean Guilder':'XCG','AUL Dollar':'AUD','(new) AZE Manat':'AZN','Bahamian Dollar':'BSD','Bahraini Dinar':'BHD','Bangl. Taka':'BDT','Barbados Dollar':'BBD','New Belar. Ruble':'BYN','Belize Dollar':'BZD','CFA Franc(XOF)':'XOF','Ngultrum':'BTN','Boliviano':'BOB','Conv. Mark':'BAM','Pula':'BWP','Braz. Real':'BRL','US Dollar':'USD','Brunei Dollar':'BND','new Lev':'BGN','Burundi Franc':'BIF','Camb. Riel':'KHR','CFA Franc(XAF)':'XAF','Canadian Dollar':'CAD','C.V. Escudo':'CVE','Caym. Dollar':'KYD','Chilean Peso':'CLP','Renminbi':'CNY','Hong Kong Dollar':'HKD','Pataca':'MOP','Colombian Peso':'COP','Comoros Franc':'KMF','Franc Congolais':'CDF','NZE Dollar':'NZD','COS Colon':'CRC','Cuban Peso':'CUP','Czech Koruna':'CZK','Danish Krone':'DKK','Dji. Francs':'DJF','Dom. Peso':'DOP','Egyptian Pound':'EGP','Nafka':'ERN','Lilangeni':'SZL','Birr':'ETB','Fiji Dollar':'FJD','CPF Franc':'XPF','Gambian Dalasi':'GMD','Lari':'GEL','new Cedi':'GHS','Quetzal (es)':'GTQ','Guinean Franc':'GNF','Guyana Dollar':'GYD','Gourde':'HTG','Lempira':'HNL','Forint':'HUF','Iceland Krona':'ISK','Indian Rupee':'INR','Rupiah':'IDR','Iranian Rial':'IRR','Iraqi Dinar':'IQD','Shekel':'ILS','Jamaican Dollar':'JMD','Yen':'JPY','Jordanian Dinar':'JOD','Tenge':'KZT','N. Korean Won':'KPW','S. Korean Won':'KRW','Kuwaiti Dinar':'KWD','Som':'KGS','Kip':'LAK','Loti':'LSL','Liberian Dollar':'LRD','Libyan Dinar':'LYD','Swiss Franc':'CHF','Ariary (New M. Franc)':'MGA','Ringgit':'MYR','Rufiyaa':'MVR','Ouguiya':'MRU','Mauritius Rupee':'MUR','Mexican Peso':'MXN','Moldovan Leu':'MDL','Mongolian Tugrik':'MNT','Morocco Dirham':'MAD','Metical (new)':'MZN','Namibia Dollar':'NAD','Nepalese Rupee':'NPR','Cordoba Oro':'NIO','Naira':'NGN','Denar':'MKD','Norwegian Krone':'NOK','Rial Omani':'OMR','Pakistani Rupee':'PKR','Balboa':'PAB','Kina':'PGK','Guarani':'PYG','Nuevo Sol':'PEN','Philipp. Peso':'PHP','Zloty':'PLN','Qatari Rial':'QAR','Leu (new)':'RON','Rouble':'RUB','Rwanda Franc':'RWF','Tala':'WST','Dobra':'STN','Saudi Riyal':'SAR','Dinar':'RSD','SEY Rupee':'SCR','Leone':'SLE','SIN Dollar':'SGD','SOI Dollar':'SBD','Rand':'ZAR','South Sudanese Pound':'SSP','S.L.Rupee':'LKR','Sudanese Pound':'SDG','Surinamese Dollar':'SRD','Swedish Krona':'SEK','Syrian Pound':'SYP','Tajik Somoni':'TJS','Thai Baht':'THB',"Pa’ anga":'TOP',"Pa' anga":'TOP','T.T. Dollar':'TTD','Tunisian Dinar':'TND','new Turkish Lira':'TRY','new Manat':'TMT','Uganda Shilling':'UGX','Hryvnia':'UAH','U.A.E. Dirham':'AED','Pound Sterling':'GBP','Peso Uruguayo':'UYU','Sum':'UZS','Vatu':'VUV','Dong':'VND','Yemeni Rial':'YER','Kwacha (New)':'ZMW'}
ISO_BY_COUNTRY = {('KENYA','Shilling'):'KES',('TANZANIA, UNITED REPUBLIC OF','Shilling'):'TZS',('MALAWI','Kwacha'):'MWK',('ARUBA','N.A. Gulder'):'AWG'}
KNOWN = set(ISO) | {c for _, c in ISO_BY_COUNTRY}
SEASON = re.compile(r'\b(Jan|Feb|Mar|March|Apr|April|May|Jun|Jul|Aug|August|Sep|Sept|September|Oct|Nov|Dec)\b', re.I)


def is_country(s):
    letters = [c for c in s if c.isalpha()]
    return letters and all(c.isupper() for c in letters) and len(letters) >= 4


def clean_season(s):
    s = s.replace('—', '–').replace('~', '–').replace('Dec,', 'Dec.').replace('Apr,', 'Apr.')
    if not re.search(r'[-–]', s):  # OCR dropped the dash: "15 Apr. 14 Dec."
        s = re.sub(r'^(\d+ \w+\.?)\s+(\d+ \w+\.?)$', r'\1 – \2', s)
    return re.sub(r'\s*[-–]\s*', ' – ', s).strip()


def clean_amount(a):
    return a.replace(' ', '').rstrip('.')   # anything else odd must go in META fixAmounts


def build(ocr, meta):
    fix_amt = {tuple(k.split('|', 1)): v for k, v in meta.get('fixAmounts', {}).items()}
    countries, cur, sub = [], None, None
    for k in sorted(ocr):
        for r in ocr[k]['data']:
            c = [x.strip() for x in r['cells']] + ['', '', '']
            name, currency, amt = c[0], c[1], clean_amount(c[2])
            name = FIX_COUNTRY.get(name, name)
            if not name or name == 'COUNTRY' or 'Page' in currency:
                continue
            cur_clean = FIX_CUR.get(currency, currency)
            if is_country(name):
                name = re.sub(r'[\s;:]+$', '', name)
                if name.endswith('.') and not name.endswith('REP.'):
                    name = name.rstrip(' .')
                name = FIX_COUNTRY.get(name, name)
                cur = {'country': name, 'currency': None, 'iso': None, 'locations': []}
                countries.append(cur); sub = None
                if cur_clean in KNOWN: cur['currency'] = cur_clean
                if amt: cur['locations'].append({'name': 'All areas', 'amount': amt})
                continue
            if cur['currency'] is None and cur_clean in KNOWN:
                cur['currency'] = cur_clean
            name = FIX_CITY.get(name, name)
            if not amt:
                sub = name; continue
            if SEASON.search(name) and (re.search(r'\d', name) or re.search(r'[—–-]', name)) or name in ('May - Sept.', 'Oct. - Apr.', 'April - August', 'September - March'):
                full = f'{sub} ({clean_season(name)})' if sub else f'All areas ({clean_season(name)})'
            else:
                full, sub = name, None
            loc = {'name': full.replace('All Areas', 'All areas'), 'amount': amt}
            if cur_clean in KNOWN and cur['currency'] and cur_clean != cur['currency']:
                loc['currency'] = cur_clean       # a location with its own currency
            cur['locations'].append(loc)
    for co in countries:
        co['iso'] = ISO_BY_COUNTRY.get((co['country'], co['currency'])) or ISO.get(co['currency'])
        if not co['iso']:
            print('NO ISO', co['country'], co['currency'], file=sys.stderr)
        for l in co['locations']:
            a = fix_amt.get((co['country'], l['name']), l['amount'])
            assert re.fullmatch(r'\d{1,3}(,\d{3})*', a), (co['country'], l)
            l['amount'] = int(a.replace(',', ''))
            if 'currency' in l:
                l['iso'] = ISO[l['currency']]
        co['country'] = co['country'].title().replace("'S", "'s").replace(' Of', ' of').replace(' And ', ' and ') \
            .replace("D'Ivoire", "d'Ivoire").replace('Us Virgin', 'US Virgin')
    return countries


if __name__ == '__main__':
    out, meta_path, *files = sys.argv[1:]
    meta = json.load(open(meta_path))
    ocr = {}
    for f in files:
        ocr.update(json.load(open(f)))
    countries = build(ocr, meta)
    doc = {k: meta[k] for k in ('id', 'title', 'source', 'url', 'validFrom', 'validTo') if k in meta}
    doc['countries'] = countries
    json.dump(doc, open(out, 'w'), ensure_ascii=False, indent=1)
    print(len(countries), 'countries', sum(len(c['locations']) for c in countries), 'locations')
