import { useEffect, useRef, useState } from "react";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import type { ComponentProps } from "react";

export default function PasswordControl(props: ComponentProps<typeof Input>) {
  const input = useRef<HTMLInputElement>(null);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setReady(true);
    const field = input.current;
    const form = field?.form;
    if (!field || !form) return;
    // Password managers should see a password input when the native form submits.
    const conceal = () => { field.type = "password"; setVisible(false); };
    form.addEventListener("submit", conceal);
    return () => form.removeEventListener("submit", conceal);
  }, []);

  return (
    <div className="relative">
      <Input {...props} ref={input} type={visible ? "text" : "password"} className="h-11 pr-12" />
      {/* An eye inside the field, like the Seller's /login (and Tokopedia/Shopee): the word "Tampilkan"
          took a quarter of a 390px field. The accessible name still says it in words. */}
      {ready && (
        <Button type="button" variant="ghost" size="icon" className="absolute top-0 right-0 size-11 text-muted-foreground hover:text-foreground" aria-controls={props.id}
          aria-label={visible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} aria-pressed={visible} onClick={() => setVisible(!visible)}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
            {visible ? (
              <><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" /><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" /><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" /><path d="m2 2 20 20" /></>
            ) : (
              <><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" /></>
            )}
          </svg>
        </Button>
      )}
    </div>
  );
}
