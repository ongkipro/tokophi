"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,MoreHorizontal,
  Pencil,
  Trash2,
  Newspaper,
  List,
  Tag,
} from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { num } from "@tokophi/lib/format";
import { useCan } from "@/components/admin/permissions";
import { toast } from "sonner";
import { deleteArticle } from "@/lib/actions/articles";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import type { BlogPost } from "@/lib/types/domain";

import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Badge } from "@tokophi/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@tokophi/ui/table";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";

import { BlogStatusBadge } from "@/components/admin/blog/status-badge";
import { AuthorCell } from "@/components/admin/blog/author-cell";
import { SearchInput } from "@tokophi/ui/admin/search-input";
import { ADMIN_LIST_PAGE_SIZE, ListPagination } from "@tokophi/ui/admin/list-pagination";

function daysAgoLabel(days: number) {
  if (days <= 0) return "hari ini";
  if (days === 1) return "kemarin";
  return `${num(days)} hari lalu`;
}

function RowActions({ id }: { id: string }) {
  const canWrite = useCan("content:write");
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const del = () =>
    start(async () => {
      try {
        await deleteArticle(id);
        toast.success("Artikel dihapus.");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menghapus — coba lagi."));
      } finally {
        setConfirmOpen(false);
      }
    });
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="Aksi artikel" className="min-h-11 min-w-11 md:min-h-0 md:min-w-0" />}
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem render={<Link href={`/blog/${id}`} />}>
          <Pencil />
          Edit
        </DropdownMenuItem>
        {canWrite && <DropdownMenuSeparator />}
        {canWrite && (
          <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => setConfirmOpen(true)}>
            <Trash2 />
            Hapus
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    {/* `deleteArticle` is a hard DELETE — no draft/archive state to fall back to. */}
    <ConfirmDelete
      open={confirmOpen}
      onOpenChange={setConfirmOpen}
      title="Hapus artikel?"
      description="Artikel ini dihapus permanen dan tidak bisa dikembalikan. Kalau hanya ingin menyembunyikannya, ubah statusnya menjadi draft lewat Edit."
      onConfirm={del}
      pending={pending}
    />
    </>
  );
}

// `blogs` = this store's own `blogs.title` rows (lib/data/articles.ts `getBlogs`). It was the mock
// constant BLOG_CATEGORIES, which is the seed's demo pair — correct on one store, wrong on all others.
export function BlogClient({ posts, blogs }: { posts: BlogPost[]; blogs: string[] }) {
  const router = useRouter();
  const canWrite = useCan("content:write");
  const [search, setSearch] = React.useState("");
  const [blog, setBlog] = React.useState<string>("all");
  const [page, setPage] = React.useState(1);

  const counts = React.useMemo(() => {
    const map: Record<string, number> = { all: posts.length };
    for (const c of blogs) {
      map[c] = posts.filter((p) => p.blog === c).length;
    }
    return map;
  }, [posts, blogs]);

  // ⚠️ `posts` belongs in the deps — the same class the `counts` memo above already got right.
  // `router.refresh()` gives this component fresh props without remounting it, so omitting `posts`
  // left a deleted article in the table while the tab counter above it dropped: one screen, two
  // answers about the same row.
  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return posts.filter((p) => {
      if (blog !== "all" && p.blog !== blog) return false;
      if (q && !p.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [search, blog, posts]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / ADMIN_LIST_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pagePosts = filtered.slice((currentPage - 1) * ADMIN_LIST_PAGE_SIZE, currentPage * ADMIN_LIST_PAGE_SIZE);

  // Reset ke halaman 1 saat filter berubah — DI RENDER, bukan di effect. Versi effect men-setState
  // sinkron setelah paint (react-hooks/set-state-in-effect): satu frame menampilkan halaman lama dari
  // filter baru, lalu render ulang. Pola resmi React "adjust state during render" (prev-tuple,
  // perbandingan Object.is yang sama dengan deps effect) memotong frame itu dan menghapus cascade.
  const [prevFilter, setPrevFilter] = React.useState([search, blog] as const);
  if (prevFilter.some((v, i) => !Object.is(v, ([search, blog] as const)[i]))) {
    setPrevFilter([search, blog] as const);
    setPage(1);
  }

  return (
    <div>
      {/* The "Kelola blog" dropdown was removed: it had no backend (this app has ONE blog, not many),
          its category items duplicated the filter Tabs below, and "Buat blog baru" duplicated "Tambah
          artikel". Every item in it was a dead no-op. */}
      <PageHeader icon={Newspaper} title="Blog" desc="Tulis artikel dan kelola blog toko Anda.">
        {canWrite && (
          <Button nativeButton={false} render={<Link href="/blog/baru" />}>
            <Plus />
            Tambah artikel
          </Button>
        )}
      </PageHeader>

      {/* Blog filter tabs */}
      <Tabs value={blog} onValueChange={(v) => setBlog(v as string)} className="mb-4">
        {/* Category count grows with the data, so this strip has no fixed width — it measured 388px
            and overflowed 360/390 phones (audit:responsive). It scrolls rather than squeezes: a
            category label crushed to "Ra…" is not a filter anyone can use. Same rule as the
            storefront gallery, and why the audit excuses horizontal scrollers. */}
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList className="w-max">
            <TabsTrigger value="all">
              <List aria-hidden />
              Semua
              <Badge variant="secondary" className="ml-1 tabular-nums">
                {num(counts.all)}
              </Badge>
            </TabsTrigger>
            {blogs.map((c) => (
              <TabsTrigger key={c} value={c}>
                <Tag aria-hidden />
                {c}
                <Badge variant="secondary" className="ml-1 tabular-nums">
                  {num(counts[c] ?? 0)}
                </Badge>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>

      {/* Toolbar */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          label="Cari artikel"
          value={search}
          onValueChange={setSearch}
          placeholder="Cari artikel…"
          className="w-full sm:max-w-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <Card className="py-0">
          <CardContent className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            <Newspaper className="size-8 text-muted-foreground" />
            {/* An untouched blog is not a search that missed — do not send a new seller filter-hunting. */}
            {posts.length === 0 ? (
              <>
                <p className="text-sm font-medium">Belum ada artikel</p>
                <p className="text-sm text-muted-foreground">
                  Tulis artikel pertama — blog membantu toko Anda ditemukan lewat pencarian.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium">Tidak ada artikel ditemukan</p>
                <p className="text-sm text-muted-foreground">
                  Coba ubah kata kunci atau filter blog Anda.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table className="table-fixed md:table-auto">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4 md:w-[34%] md:px-4">Artikel</TableHead>
                <TableHead className="hidden px-4 md:table-cell">Blog</TableHead>
                <TableHead className="hidden px-4 md:table-cell">Penulis</TableHead>
                <TableHead className="w-20 md:w-auto md:px-4">Status</TableHead>
                <TableHead className="hidden px-4 md:table-cell">Tanggal</TableHead>
                <TableHead className="w-14 md:w-12 md:px-4"><span className="sr-only">Aksi</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagePosts.map((p) => (
                <TableRow
                  key={p.id}
                  onClick={() => router.push(`/blog/${p.id}`)}
                  className="cursor-pointer"
                >
                  <TableCell className="max-w-sm py-3.5 pl-4 md:w-[34%] md:px-4">
                    <Link
                      href={`/blog/${p.id}`}
                      className="block max-md:-my-3 max-md:py-3 rounded-sm whitespace-normal break-words font-medium leading-5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title={p.title}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Clamp on the inner span: on the link itself the 44px tap padding showed the clipped third line over the caption (F7 part 2). */}
                      <span className="line-clamp-2">{p.title}</span>
                    </Link>
                    <p className="mt-1 line-clamp-1 text-xs whitespace-normal break-all text-muted-foreground">
                      <span className="md:hidden">{p.blog} · {p.author} · {daysAgoLabel(p.publishedDaysAgo)}</span>
                      <span className="hidden md:inline">{p.excerpt}</span>
                    </p>
                  </TableCell>
                  <TableCell className="hidden px-4 py-3.5 md:table-cell">
                    <Badge variant="secondary">{p.blog}</Badge>
                  </TableCell>
                  <TableCell className="hidden px-4 py-3.5 md:table-cell">
                    <AuthorCell name={p.author} />
                  </TableCell>
                  <TableCell className="py-3.5 md:px-4">
                    <BlogStatusBadge published={p.published} />
                  </TableCell>
                  <TableCell className="hidden px-4 py-3.5 text-sm text-muted-foreground tabular-nums whitespace-nowrap md:table-cell">
                    {daysAgoLabel(p.publishedDaysAgo)}
                  </TableCell>
                  <TableCell
                    className="px-1.5 text-right md:px-4"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <RowActions id={p.id} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPagination page={currentPage} total={filtered.length} unit="artikel" onPageChange={setPage} />
        </Card>
      )}
    </div>
  );
}
