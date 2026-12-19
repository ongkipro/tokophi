import { useState } from "react";
import { Button } from "@tokophi/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@tokophi/ui/dialog";
import Icon from "./Icon";
import type { IconName } from "./icon-paths";

type Props = {
  title: string;
  description: string;
  submit: string;
  action?: string;
  intent?: string;
  /** The action's glyph, on the trigger and on the confirming button (same action, same icon). */
  icon?: IconName;
};

export default function ConfirmAction({ title, description, submit, action, intent, icon }: Props) {
  // A native POST: the page leaves once the server answers. Until then a second press is swallowed,
  // so the action cannot be sent twice. The button is not `disabled` (a disabled control is left out of
  // the form data); `aria-disabled` says it is busy.
  const [pending, setPending] = useState(false);
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="destructive" className="h-auto min-h-11 self-start whitespace-normal text-left" />}>
        {icon && <Icon name={icon} />}
        {title}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{description}</DialogDescription>
        </DialogHeader>
        <form method="post" action={action} onSubmit={(e) => (pending ? e.preventDefault() : setPending(true))}>
          {intent && <input type="hidden" name="do" value={intent} />}
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" className="min-h-11" />}><Icon name="x" />Batal</DialogClose>
            <Button type="submit" variant="destructive" className="min-h-11" aria-disabled={pending || undefined}>
              {icon && <Icon name={icon} />}
              {pending ? "Memproses…" : submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
