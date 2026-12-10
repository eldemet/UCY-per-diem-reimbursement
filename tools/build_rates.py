import json, re
d={}
import sys
for f in (sys.argv[1:] or ['/tmp/ocrA.json','/tmp/ocrB.json']): d.update(json.load(open(f)))
FIX_AMT = {('GUINEA','Elsewhere'):'1,413,600', ('THAILAND','Hua Hin'):'7,467', ('UNITED STATES OF AMERICA','San Francisco'):'418'}
FIX_COUNTRY = {'COTE D" IVOIRE':"COTE D'IVOIRE",'BOSNIA ~ HERZEGOVINA':'BOSNIA - HERZEGOVINA','MALTA.':'MALTA','UNITED ARAB ENIRATES':'UNITED ARAB EMIRATES','LIBYAN':'LIBYA','LICHTENSTEIN':'LIECHTENSTEIN','ANDORA':'ANDORRA'}
FIX_CITY = {'Thilisi':'Tbilisi','N‘djamena':"N'djamena",'Bukavu,, Goma':'Bukavu, Goma','Eisewhere':'Elsewhere','The Gaza Sirip':'The Gaza Strip','Maracay and. Valencia':'Maracay and Valencia','Vava"u':"Vava'u",'Nuku’Alofa':"Nuku'Alofa",'Astana/ Nur- Sultan':'Astana / Nur-Sultan','Constantinoupoli':'Istanbul (Constantinoupoli)','Smyrne':'Izmir (Smyrne)'}
FIX_CUR = {'Brunet Dollar':'Brunei Dollar','Burundi France':'Burundi Franc','France Congolais':'Franc Congolais','Queizal (és)':'Quetzal (es)','Guinean France':'Guinean Franc','lragi Dinar':'Iraqi Dinar','Sudanese Potind':'Sudanese Pound','E.C, Dollar':'E.C. Dollar','’ Euro':'Euro','U.A.E.. Dirham':'U.A.E. Dirham','Mongo. Tugrik':'Mongolian Tugrik'}
ISO = {'Afghani':'AFN','Lek(e)':'ALL','Algerian Dinar':'DZD','Euro':'EUR','Kwanza':'AOA','E.C. Dollar':'XCD','Argentine Peso':'ARS','Armenian Dram':'AMD','N.A. Gulder':'ANG','AUL Dollar':'AUD','(new) AZE Manat':'AZN','Bahamian Dollar':'BSD','Bahraini Dinar':'BHD','Bangl. Taka':'BDT','Barbados Dollar':'BBD','New Belar. Ruble':'BYN','Belize Dollar':'BZD','CFA Franc(XOF)':'XOF','Ngultrum':'BTN','Boliviano':'BOB','Conv. Mark':'BAM','Pula':'BWP','Braz. Real':'BRL','US Dollar':'USD','Brunei Dollar':'BND','new Lev':'BGN','Burundi Franc':'BIF','Camb. Riel':'KHR','CFA Franc(XAF)':'XAF','Canadian Dollar':'CAD','C.V. Escudo':'CVE','Caym. Dollar':'KYD','Chilean Peso':'CLP','Renminbi':'CNY','Hong Kong Dollar':'HKD','Pataca':'MOP','Colombian Peso':'COP','Comoros Franc':'KMF','Franc Congolais':'CDF','NZE Dollar':'NZD','COS Colon':'CRC','Cuban Peso':'CUP','Czech Koruna':'CZK','Danish Krone':'DKK','Dji. Francs':'DJF','Dom. Peso':'DOP','Egyptian Pound':'EGP','Nafka':'ERN','Lilangeni':'SZL','Birr':'ETB','Fiji Dollar':'FJD','CPF Franc':'XPF','Gambian Dalasi':'GMD','Lari':'GEL','new Cedi':'GHS','Quetzal (es)':'GTQ','Guinean Franc':'GNF','Guyana Dollar':'GYD','Gourde':'HTG','Lempira':'HNL','Forint':'HUF','Iceland Krona':'ISK','Indian Rupee':'INR','Rupiah':'IDR','Iranian Rial':'IRR','Iraqi Dinar':'IQD','Shekel':'ILS','Jamaican Dollar':'JMD','Yen':'JPY','Jordanian Dinar':'JOD','Tenge':'KZT','N. Korean Won':'KPW','S. Korean Won':'KRW','Kuwaiti Dinar':'KWD','Som':'KGS','Kip':'LAK','Loti':'LSL','Liberian Dollar':'LRD','Libyan Dinar':'LYD','Swiss Franc':'CHF','Ariary (New M. Franc)':'MGA','Ringgit':'MYR','Rufiyaa':'MVR','Ouguiya':'MRU','Mauritius Rupee':'MUR','Mexican Peso':'MXN','Moldovan Leu':'MDL','Mongolian Tugrik':'MNT','Morocco Dirham':'MAD','Metical (new)':'MZN','Namibia Dollar':'NAD','Nepalese Rupee':'NPR','Cordoba Oro':'NIO','Naira':'NGN','Denar':'MKD','Norwegian Krone':'NOK','Rial Omani':'OMR','Pakistani Rupee':'PKR','Balboa':'PAB','Kina':'PGK','Guarani':'PYG','Nuevo Sol':'PEN','Philipp. Peso':'PHP','Zloty':'PLN','Qatari Rial':'QAR','Leu (new)':'RON','Rouble':'RUB','Rwanda Franc':'RWF','Tala':'WST','Dobra':'STN','Saudi Riyal':'SAR','Dinar':'RSD','SEY Rupee':'SCR','Leone':'SLE','SIN Dollar':'SGD','SOI Dollar':'SBD','Rand':'ZAR','South Sudanese Pound':'SSP','S.L.Rupee':'LKR','Sudanese Pound':'SDG','Surinamese Dollar':'SRD','Swedish Krona':'SEK','Syrian Pound':'SYP','Tajik Somoni':'TJS','Thai Baht':'THB',"Pa’ anga":'TOP','T.T. Dollar':'TTD','Tunisian Dinar':'TND','new Turkish Lira':'TRY','new Manat':'TMT','Uganda Shilling':'UGX','Hryvnia':'UAH','U.A.E. Dirham':'AED','Pound Sterling':'GBP','Peso Uruguayo':'UYU','Sum':'UZS','Vatu':'VUV','Dong':'VND','Yemeni Rial':'YER','Kwacha (New)':'ZMW'}
ISO_BY_COUNTRY = {('KENYA','Shilling'):'KES',('TANZANIA, UNITED REPUBLIC OF','Shilling'):'TZS',('MALAWI','Kwacha'):'MWK',('ARUBA','N.A. Gulder'):'AWG'}
season = re.compile(r'(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|April|September)', re.I)
def is_country(s):
    letters=[c for c in s if c.isalpha()]
    return letters and all(c.isupper() for c in letters) and len(letters)>=4
def clean_season(s):
    s=s.replace('—','–').replace('~','–').replace('Dec,','Dec.').replace('Apr,','Apr.')
    s=re.sub(r'(\d+ \w+\.?)\s*[-–]?\s*(\d+ \w+\.?)$', r'\1 – \2', s) if '–' not in s and '-' not in s.split('.')[-1] else s
    s=re.sub(r'\s*[-–]\s*',' – ',s)
    return s.strip()
countries=[]; cur=None; sub=None
for k in sorted(d):
    for r in d[k]['data']:
        c=[x.strip() for x in r['cells']] + ['','','']
        name,currency,amt=c[0],c[1],c[2].replace(' ','')
        if name in ('COUNTRY',) or 'Page' in currency or (not name and not amt): continue
        if is_country(name):
            name=FIX_COUNTRY.get(name,name)
            cur={'country':name,'currency':None,'iso':None,'locations':[]}; countries.append(cur); sub=None
            if currency: cur['currency']=FIX_CUR.get(currency,currency)
            if amt: cur['locations'].append({'name':'All areas','amount':amt})
            continue
        if cur['currency'] is None and currency: cur['currency']=FIX_CUR.get(currency,currency)
        name=FIX_CITY.get(name,name)
        if not amt:
            sub=name; continue
        if season.search(name) and (re.search(r'\d',name) or re.search(r'[—–-]',name)) or name in ('May - Sept.','Oct. - Apr.','April - August','September - March'):
            label=clean_season(name)
            full = f'{sub} ({label})' if sub else f'All areas ({label})'
        else:
            full=name; sub=None if not season.search(name) else sub
        full = full.replace('  ',' ')
        cur['locations'].append({'name':full.replace('All Areas','All areas'),'amount':amt})
for co in countries:
    co['iso']=ISO_BY_COUNTRY.get((co['country'],co['currency'])) or ISO.get(co['currency'])
    for l in co['locations']:
        a=FIX_AMT.get((co['country'],l['name']), l['amount'])
        assert re.fullmatch(r'\d{1,3}(,\d{3})*',a), (co['country'],l)
        l['amount']=int(a.replace(',',''))
    co['country']=co['country'].title().replace('Us Virgin','US Virgin').replace("'S","'s").replace(' Of',' of').replace(' And ',' and ').replace('Dem.','Dem.').replace("D'Ivoire","d'Ivoire")
    if not co['iso']: print('NO ISO',co['country'],co['currency'])
out={'id':'CY-MOF-2025-03','title':'Cyprus Ministry of Finance – Daily Subsistence Allowance Rates','source':'Circular No. 1769, 20 Feb 2025 (Public Administration & Personnel Dept., ref. ΤΔΔΠ 13.12.004.001)','url':'https://www.mof.gov.cy/mof/papd/papd.nsf/00438BE25542E97DC2258C37004535E2/$file/89453044.pdf','validFrom':'2025-03-01','validTo':'2026-02-28','countries':countries}
json.dump(out,open('rates.json','w'),ensure_ascii=False,indent=1)
print(len(countries),'countries', sum(len(c['locations']) for c in countries),'locations')
