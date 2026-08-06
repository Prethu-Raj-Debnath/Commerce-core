export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center bg-muted px-6 py-16">
      <section className="w-full max-w-xl rounded-xl border bg-card p-8 shadow-sm">
        <p className="text-sm font-medium text-muted-foreground">Phase A: Foundation</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Commerce-Core is ready for development.
        </h1>
        <p className="mt-4 leading-7 text-muted-foreground">
          The project scaffold, shared UI foundation, and local configuration are in place.
          Database and commerce modules will be added in the next implementation issue.
        </p>
        
      </section>
    </main>
  );
}

// "use client";
// import { authClient } from "@/lib/auth/client";

// export default function Home() {
//   return (
//     <main className="flex flex-1 items-center justify-center bg-muted px-6 py-16">
//       <section className="w-full max-w-xl rounded-xl border bg-card p-8 shadow-sm">
//         <p className="text-sm font-medium text-muted-foreground">Phase A: Foundation</p>
//         <h1 className="mt-2 text-3xl font-semibold tracking-tight">
//           Commerce-Core is ready for development.
//         </h1>
//         <p className="mt-4 leading-7 text-muted-foreground">
//           The project scaffold, shared UI foundation, and local configuration are in place.
//           Database and commerce modules will be added in the next implementation issue.
//         </p>
//        <button onClick={async () => {
//   const { error } = await authClient.requestPasswordReset({
//     email: "prethuraj2002@gmail.com",
//     redirectTo: "http://localhost:3000/reset-password",
//   });
//   if (error) console.error(error);
//   else alert("Check your email");
// }}>
//   Test forgot password
// </button>
//       </section>
//     </main>
//   );
// }


// "use client";

// export default function Home() {
//   return (
//     <main className="flex flex-1 items-center justify-center bg-muted px-6 py-16">
//       <section className="w-full max-w-xl rounded-xl border bg-card p-8 shadow-sm">
//         <p className="text-sm font-medium text-muted-foreground">Phase A: Foundation</p>
//         <h1 className="mt-2 text-3xl font-semibold tracking-tight">
//           Commerce-Core is ready for development.
//         </h1>
//         <p className="mt-4 leading-7 text-muted-foreground">
//           The project scaffold, shared UI foundation, and local configuration are in place.
//           Database and commerce modules will be added in the next implementation issue.
//         </p>
//         <button onClick={() => {
//           fetch("/api/auth/sign-in/social", {
//             method: "POST",
//             headers: { "Content-Type": "application/json" },
//             body: JSON.stringify({ provider: "google", callbackURL: "/" }),
//           })
//           .then(res => res.json())
//           .then(data => {
//             if (data.url) window.location.href = data.url;
//           });
//         }}>
//           Sign in with Google
//         </button>
//       </section>
//     </main>
//   );
// }