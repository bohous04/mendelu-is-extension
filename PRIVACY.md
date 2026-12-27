# Zásady ochrany osobních údajů: IS+

Platí pro aplikaci IS+ pro Android a iOS a pro stejnojmenné rozšíření prohlížeče.
Neoficiální aplikace. Není nijak spojena s Mendelovou univerzitou v Brně, univerzita ji nevytvořila ani nepodporuje.
IS+ je studentský projekt.

## Co aplikace dělá s vašimi údaji

- Aplikace zobrazuje Univerzitní informační systém (https://is.mendelu.cz) a přidává k němu přehled:
  rozvrh, předměty a hodnocení, zkouškové termíny, menzu a mapu kampusu.
- Přihlašujete se přímo do IS (jménem a heslem, nebo přes eID). Přihlašovací údaje aplikace nečte,
  neukládá ani nikam neposílá; přihlášení drží IS svým cookie v úložišti aplikace v telefonu
  (u rozšíření v prohlížeči jako u každého jiného webu).
- Aby se uložený přehled mohl ukázat hned po otevření, aplikace přečte přihlašovací cookie IS a uloží si jen jeho
  otisk (SHA-256), ze kterého cookie nejde zjistit. Podle něj pozná, že jste pořád přihlášení vy. Samotné cookie
  neukládá, nikam neposílá a cookies jiných webů nečte. Otisk se smaže spolu s ostatními údaji.
- Heslo a certifikát pro eduroam čte aplikace z IS, jen když otevřete panel eduroam. Neukládá je
  a použije je jen pro nastavení Wi-Fi, o které sami požádáte.
- Údaje, které aplikace z IS načte (rozvrh, předměty, hodnocení, termíny), si ukládá jen
  v soukromém úložišti aplikace (u rozšíření v úložišti rozšíření v prohlížeči) ve vašem zařízení,
  aby se přehled otevřel rychle.
- Nikomu je neposílá. Aplikace nemá vlastní server, analytiku, reklamy ani sledování.

## S kým aplikace komunikuje

- **is.mendelu.cz**: samotný informační systém, s vaším přihlášením.
- **skm.mendelu.cz** a **sklubpixie.cz**: veřejné jídelní lístky menzy, bez cookies a bez vašich údajů.
- **webiskam.mendelu.cz**: jen když to povolíte tlačítkem „Zobrazit zůstatek ISIC“. Rozšíření i aplikace
  s vaším přihlášením do WebISKAM přečtou stránku Konta (zůstatky kont) a uloží si ji v zařízení jako ostatní údaje.
  V aplikaci se do WebISKAM přihlašujete v jejím okně přímo na přihlašovací stránce univerzity; aplikace heslo nečte.
  Nic tam neodesílají ani neplatí.
- **tile.openstreetmap.org**: podkladová mapa kampusu, bez vašich údajů.

## Smazání údajů

Odhlášením z IS končí přihlášení. Smazáním dat aplikace v nastavení telefonu nebo jejím odinstalováním
se smaže všechno, co si aplikace uložila. U rozšíření se všechno smaže jeho odebráním z prohlížeče.

## Kontakt

Dotazy a chyby: https://github.com/bohous04/mendelu-is-extension/issues

Platné od 27. 12. 2026.
