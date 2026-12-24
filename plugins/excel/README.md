# XRayDar for Excel

A custom-functions add-in hosted at `https://gq-xraydar.vercel.app/excel/`. It holds no maths: `=XRAYDAR.VALUE("TCS","pe")`, `=XRAYDAR.SCREEN("rsiD","<",30,"India")`, `=XRAYDAR.SERIES("^TNX")` ask the `/v1` API with the person's own token (scopes market, indices).

Install: Excel for Microsoft 365 (Windows, Mac or web) > Insert > Add-ins > My Add-ins > Upload My Add-in > `manifest.xml` (from the Connect AI Apps page). For a whole company, an admin uploads the same file under Integrated apps. Then Home > XRayDar > paste the token.

Checked: the functions against a stand-in Excel (tests/excelAddin.test.mjs); the manifest is well-formed XML. NOT yet checked by Microsoft's validator or opened in a real Excel (neither can be reached from the build machine).
