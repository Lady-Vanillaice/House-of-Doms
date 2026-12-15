# Online-Zahlung mit CCBill

House of Doms ist gegenüber CCBill **eine** Händlerin (Merchant of Record). Alle Zahlungen
(Abos, Pay-per-View, Anzahlungen für Studio-Sessions) laufen über dieses eine Konto. Jede Zahlung
wird in `payment_checkouts` mit der empfangenden Domina (`creator_id`) gespeichert. Daraus
werden später die Auszahlungen an die Dominas berechnet.

Solange die Variablen unten fehlen, bleibt alles wie bisher: manuelle Zahlung, die Domina
bestätigt den Eingang selbst.

## 1. Bei CCBill einrichten (Admin-Portal)

1. **Unterkonto** für house-of-doms.com anlegen lassen (Kontonummer + Unterkonto notieren).
2. **FlexForm** anlegen, Dynamic Pricing aktivieren (Form **und** Unterkonto). Flex-ID notieren.
3. **Encryption Key / Salt** beim CCBill-Support anfordern (für Dynamic Pricing nötig).
4. **Passthrough-Feld** `hodPaymentId` beim Merchant Support registrieren lassen.
5. **Approval-URL**: `https://www.house-of-doms.com/zahlung?status=ok`
   **Denial-URL**: `https://www.house-of-doms.com/zahlung?status=abgelehnt`
6. **Webhook-URL** (Format: Formular-Daten oder JSON, beides geht):
   `https://www.house-of-doms.com/api/payments/ccbill/webhook/<CCBILL_WEBHOOK_TOKEN>`
   Ereignisse: NewSaleSuccess, NewSaleFailure, RenewalSuccess, RenewalFailure, Cancellation,
   Expiration, Refund, Void, Return, Chargeback.
7. Für Jahres-Abos muss eine Abo-Laufzeit von 365 Tagen freigeschaltet sein (Standard: 30/60/90).
   Testphasen der Pakete werden bei CCBill-Zahlung noch nicht abgebildet.

## 2. Vercel-Umgebungsvariablen (Production)

| Variable | Inhalt |
| --- | --- |
| `CCBILL_ACCOUNT_NUMBER` | Kontonummer (clientAccnum) |
| `CCBILL_SUBACCOUNT` | Unterkonto (clientSubacc), z. B. `0000` |
| `CCBILL_FLEXFORM_ID` | Flex-ID des Bezahlformulars |
| `CCBILL_SALT` | Encryption Key (Salt) |
| `CCBILL_WEBHOOK_TOKEN` | lange Zufallszeichenkette, z. B. `openssl rand -hex 32` |
| `SUPABASE_SERVICE_ROLE_KEY` | wird ebenfalls gebraucht |

Optional zum Testen: `CCBILL_ALLOW_ANY_IP=1` (schaltet die Prüfung der CCBill-Absender-IPs ab).

## 3. Sicherheit

- Betrag und Empfängerin werden nur serverseitig aus der Datenbank gelesen.
- Der Preis in der Bezahl-URL ist per `formDigest` (MD5 mit Salt) gegen Änderung geschützt.
- Webhooks: geheimes Token im Pfad, Absender-IP aus den CCBill-Netzen, Prüfsumme
  `dynamicPricingValidationDigest` und Betragsvergleich beim Verkauf, doppelte Zustellung wird erkannt.
- Im Protokoll `payment_events` landen keine Karten- oder Adressdaten.

## Code

- `lib/payments/ccbill.ts` – Konfiguration, Bezahl-URL, Webhook-Prüfung
- `app/api/payments/ccbill/checkout` – startet eine Zahlung
- `app/api/payments/ccbill/webhook/[token]` – Webhook
- `supabase/migrations/052_ccbill_payments.sql` – Tabellen und `payment_apply()`
