import { Button } from "@tokophi/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@tokophi/ui/dialog";

type Props = {
  title: string;
  description: string;
  submit: string;
  action?: string;
  intent?: string;
};

export default function ConfirmAction({ title, description, submit, action, intent }: Props) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="destructive" className="h-auto min-h-11 whitespace-normal text-left" />}>
        {title}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{description}</DialogDescription>
        </DialogHeader>
        <form method="post" action={action}>
          {intent && <input type="hidden" name="do" value={intent} />}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" className="min-h-11" />}>Batal</DialogClose>
            <Button type="submit" variant="destructive" className="min-h-11">{submit}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
