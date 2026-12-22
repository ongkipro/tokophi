import AdminNotFound from "./(admin)/not-found";

/** An address no route answers: the same sentence, outside the shell. */
export default function RootNotFound() {
  return <main className="mx-auto flex min-h-dvh max-w-xl items-center justify-center p-4 [&>*]:w-full"><AdminNotFound /></main>;
}
