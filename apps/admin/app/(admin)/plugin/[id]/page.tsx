import { notFound } from "next/navigation";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { PluginCard } from "@/components/admin/plugin/plugin-card";
import { findPlugin } from "@/lib/plugins/registry";
import { Plug } from "lucide-react";

// Toko Online → Plugin → <plugin>: ONE plugin's connection and settings (PLUG-NAV-2). The list at
// `/plugin` only switches plugins on and off; everything a plugin needs typed in lives here.
// `plugins:manage` (owner-only) is enforced in every action; the card hides itself from other roles.
export default async function PluginSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const plugin = findPlugin(id);
  if (!plugin) notFound();
  return (
    <div>
      <PageHeader icon={Plug} title={plugin.name} desc={plugin.description} />
      <div>
        <PluginCard view={plugin.id} />
      </div>
    </div>
  );
}
