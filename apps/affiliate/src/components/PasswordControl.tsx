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
      <Input {...props} ref={input} type={visible ? "text" : "password"} className="h-12 pr-23" />
      {ready && (
        <Button type="button" variant="ghost" className="absolute top-0.5 right-0.5 h-11" aria-controls={props.id}
          aria-label={visible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} onClick={() => setVisible(!visible)}>
          {visible ? "Sembunyi" : "Tampilkan"}
        </Button>
      )}
    </div>
  );
}
