"use client"

import { BuyerEmailCard } from "@/components/admin/pengaturan/buyer-email-card";
import { NotificationSettings } from "@/components/admin/pengaturan/notification-settings";
import * as React from "react"
import { redirect, useSearchParams } from "next/navigation"
import {
  Bell,
  Bot,
  Globe,
  Landmark,
  Receipt,
  Truck,
  Users,
  Store,
  ShieldCheck,
  Handshake,
  Settings,
} from "lucide-react"

import { PageHeader } from "@tokophi/ui/admin/page-header"
import { Card } from "@tokophi/ui/card"
import { useAssistantUrl, useBuyerAccountsEnabled, useStoreHref } from "@/components/admin/store-context"
import { settingsSectionVisible } from "@/lib/nav"
import { SenderAddressCard } from "@/components/admin/pengaturan/sender-address-card"
import { JasaKirimCard } from "@/components/admin/pengaturan/jasa-kirim-card"
import { MengantarCard } from "@/components/admin/pengaturan/mengantar-card"
import { RekeningCard } from "@/components/admin/pengaturan/rekening-card"
import { StoreProfileCard } from "@/components/admin/pengaturan/store-profile-card"
import { DomainCard } from "@/components/admin/pengaturan/domain-card"
import { PenggunaCard } from "@/components/admin/pengaturan/pengguna-card"
import { PajakCard } from "@/components/admin/pengaturan/pajak-card"
import { ReturCard } from "@/components/admin/pengaturan/retur-card"
import { PengaduanCard } from "@/components/admin/pengaturan/pengaduan-card"
import { AssistantsCard } from "@/components/admin/pengaturan/assistants-card"
import { AffiliateCard } from "@/components/admin/pengaturan/affiliate-card"

// NOTE: there is no "pembayaran" section. Payment channels are a PLATFORM decision
// (super-admin → platform_payment_channels) and flow straight to the shopper's checkout.
// The merchant does not pick them — the old tab wrote store_settings.payment_channels /
// payment_fee_bearer, which NOTHING read: the storefront reads the platform table and the
// order API validates against AUTOLARIS_KNOWN_CHANNELS. It was an illusion of control.
type Section =
  | "profil"
  | "pengiriman"
  | "pembeli"
  | "domain"
  | "rekening"
  | "pajak"
  | "pengguna"
  | "affiliate"
  | "asisten"
  | "notifikasi"

const SECTIONS: {
  id: Section
  label: string
  desc: string
  icon: React.ReactNode
}[] = [
  { id: "profil", label: "Profil Toko", desc: "Nama, logo, kontak", icon: <Store /> },
  { id: "pengiriman", label: "Pengiriman", desc: "Alamat gudang, layanan, COD", icon: <Truck /> },
  { id: "pembeli", label: "Layanan Pembeli", desc: "Retur & komplain", icon: <ShieldCheck /> },
  { id: "domain", label: "Domain", desc: "Domain kustom storefront", icon: <Globe /> },
  { id: "rekening", label: "Rekening", desc: "Rekening tujuan transfer pembeli", icon: <Landmark /> },
  { id: "pajak", label: "Pajak", desc: "PPN & NPWP", icon: <Receipt /> },
  { id: "pengguna", label: "Pengguna", desc: "Anggota & peran", icon: <Users /> },
  // ADR 0022: the store affiliate programme switch, deep link `/pengaturan?section=affiliate`.
  { id: "affiliate", label: "Affiliate", desc: "Program affiliate toko", icon: <Handshake /> },
  { id: "asisten", label: "Asisten AI", desc: "Hubungkan & putuskan", icon: <Bot /> },
  {
    id: "notifikasi",
    label: "Notifikasi",
    desc: "Suara & email pembeli",
    icon: <Bell />,
  },
]

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Navigasi. Deep link `/pengaturan?section=alamat` (the Dashboard's Mengantar banner): the page's own
  // `searchParams` prop read with React `use()` (Next 16 page.md, "Client Component pages"), so server
  // and client start on the same section — no effect, no hydration mismatch. An unknown value is
  // ignored, never trusted as a Section.
  const wanted = React.use(searchParams).section
  // Plugins moved to their own page under Tema (PLUG-NAV, 2026-11-16). Old deep links — Kelola's emails,
  // docs, bookmarks — still land: `redirect` during render is allowed in a Client Component (Next 16
  // redirect.md) and is a server-side redirect on first load.
  const storeHref = useStoreHref()
  if (wanted === "plugin") redirect(storeHref("/plugin"))
  // Layanan Pembeli exists only while the TokoΦ Account feature is ON (ADR 0016) — a typed
  // `?section=pembeli` falls back to Profil when it is off, and the section is not listed.
  const buyerAccounts = useBuyerAccountsEnabled()
  const assistantUrl = useAssistantUrl()
  const sections = SECTIONS.filter((s) => settingsSectionVisible(s.id, buyerAccounts) && (s.id !== "asisten" || assistantUrl !== null))
  // `?section=alamat` (Dashboard banner, Panduan, mengantar-readiness) is an ALIAS of Pengiriman since the
  // pickup address became step 1 there (SHIP-CONFIG-1204).
  //
  // The section IS the URL. `useSearchParams` follows both a navigation (⌘K, a link) and the
  // `history.replaceState` in `pick`; the `searchParams` prop only follows navigations, so keeping a copy
  // in state left ⌘K dead when it aimed at the section the page was first opened on.
  const inUrl = useSearchParams().get("section")
  const wantedId = inUrl === "alamat" ? "pengiriman" : inUrl
  const section: Section = sections.find((s) => s.id === wantedId)?.id ?? "profil"
  // Keep the section in the URL (O-14) so reload, Back and a shared link land on the same section.
  // `history.replaceState` (Next 16 supports it natively) — no navigation, no server round-trip.
  const pick = (id: string) => {
    const next = sections.find((item) => item.id === id)?.id ?? "profil"
    const url = new URL(window.location.href)
    url.searchParams.set("section", next)
    window.history.replaceState(null, "", url)
  }

  return (
    <div>
      <PageHeader icon={Settings}
        title="Pengaturan"
        desc="Kelola profil toko, pengiriman, rekening, dan pengguna."
      />

      <div className="grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)]">
        {/* LEFT RAIL */}
        <div className="h-fit lg:sticky lg:top-6">
          <label className="flex flex-col gap-1.5 text-sm font-medium lg:hidden">
            Bagian pengaturan
            <select
              className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              value={section}
              onChange={(event) => pick(event.target.value)}
            >
              {sections.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <Card className="hidden p-1.5 lg:flex">
            <nav aria-label="Bagian pengaturan" className="flex flex-col gap-0.5">
              {sections.map((s) => {
                const active = section === s.id
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => pick(s.id)}
                    aria-current={active ? "page" : undefined}
                    className={[
                      "flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                      active
                        ? "bg-primary/10 text-primary"
                        : "text-foreground hover:bg-muted",
                    ].join(" ")}
                  >
                    <span
                      aria-hidden
                      className={["shrink-0 [&_svg]:size-4", active ? "text-foreground" : "text-muted-foreground"].join(" ")}
                    >
                      {s.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {s.label}
                      </span>
                      <span
                        className={[
                          "block truncate text-xs",
                          active ? "text-primary/70" : "text-muted-foreground",
                        ].join(" ")}
                      >
                        {s.desc}
                      </span>
                    </span>
                  </button>
                )
              })}
            </nav>
          </Card>
        </div>

        {/* RIGHT CONTENT */}
        <div className="min-w-0 space-y-5">
          {/* PROFIL TOKO */}
          {section === "profil" && (
            <StoreProfileCard />
          )}

          {/* PENGIRIMAN — jasa kirim + COD. Grouped by KiriminAja's own speed classes.
              The old block let the merchant tick COURIERS ("JNE"), which cannot express "JNE
              Reguler yes, JNE YES no", and drew from a hand-written roster that had drifted from
              the API. It also carried two toggles — "Ambil di tempat" and "Gratis ongkir
              Rp250.000" — that were plain useState with NO column and NO action behind them: the
              merchant set them and nothing whatsoever happened. Removed rather than left lying. */}
          {/* PENGIRIMAN — one page, three steps in the order a seller sets them up (SHIP-CONFIG-1204):
              ① Alamat gudang (prices ongkir) ② Layanan kirim ③ COD, then the Mengantar account that books
              and collects. Gratis ongkir moved to Diskon (it is a promotion). */}
          {section === "pengiriman" && (
            <div className="space-y-5">
              <SenderAddressCard />
              <JasaKirimCard />
              <MengantarCard />
            </div>
          )}

          {/* LAYANAN PEMBELI (ADR 0016, BUYER-ACCOUNT-P1) — the two promises a buyer reads on an order
              in their Akun TokoΦ: the return window and the complaint-resolution period. Both NULL by
              default = the buyer is shown nothing; we never make a promise on the store's behalf. */}
          {section === "pembeli" && buyerAccounts && (
            <div className="grid gap-5">
              <ReturCard />
              <PengaduanCard />
            </div>
          )}

          {/* REKENING — where a payout is SENT. Same single writer as Saldo → Rekening
              (lib/actions/rekening saveBankAccount), so the two screens cannot drift apart about
              where a merchant's money goes. */}
          {section === "rekening" && (
            <div>
              <RekeningCard />
            </div>
          )}

          {/* DOMAIN */}
          {section === "domain" && (
            <div>
              <DomainCard />
            </div>
          )}

          {/* PAJAK — real PPN settings, persisted to store_settings + priced by the order API */}
          {section === "pajak" && <PajakCard />}

          {/* PENGGUNA — real store_users list + invite/role/remove (lib/actions/users.ts) */}
          {section === "pengguna" && <PenggunaCard />}

          {/* AFFILIATE — the seller's own switch (ADR 0022); the programme itself lives on /affiliate */}
          {section === "affiliate" && <AffiliateCard />}

          {/* ASISTEN AI (ADR 0024) — listed only while the feature is on and the role may connect one */}
          {section === "asisten" && assistantUrl && <AssistantsCard url={assistantUrl} />}

          {/* NOTIFIKASI */}
          {section === "notifikasi" && (
            <div className="space-y-5">
              <NotificationSettings />
              <BuyerEmailCard />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
