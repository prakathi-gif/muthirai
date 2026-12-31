import { LinkChecker } from "../components/link-checker";
import { TamperDemo } from "../components/tamper-demo";
import { ButtonLink } from "../components/ui";

const people = [
  {
    who: "Colleges",
    what: "Issue one certificate or a thousand from a spreadsheet. Cancel one if it was a mistake.",
  },
  {
    who: "Students",
    what: "Share your degree without your marks. Choose the details and when the link stops working.",
  },
  {
    who: "Employers",
    what: "Open the link or scan the QR code. You get an answer in seconds, without an account.",
  },
];

export default function HomePage() {
  return (
    <div className="flex flex-col gap-20">
      <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
        <div className="flex flex-col gap-6">
          <h1 className="text-4xl leading-tight font-bold sm:text-6xl sm:leading-[1.05]">
            Change one mark and the seal breaks
          </h1>
          <p className="max-w-prose text-lg text-muted">
            Colleges seal certificates on Muthirai. If anyone edits one, even by a single mark, the
            seal no longer matches.
          </p>
          <LinkChecker />
        </div>
        <TamperDemo />
      </div>

      <section aria-labelledby="who">
        <h2 id="who" className="text-2xl font-bold">
          Who uses it
        </h2>
        <dl className="mt-6 grid gap-x-10 gap-y-8 md:grid-cols-3">
          {people.map(({ who, what }) => (
            <div key={who} className="border-t-2 border-ink pt-4">
              <dt className="text-lg font-semibold">{who}</dt>
              <dd className="mt-1 text-muted">{what}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="limits" className="max-w-prose">
        <h2 id="limits" className="text-2xl font-bold">
          What a matching seal does not tell you
        </h2>
        <p className="mt-3 text-muted">
          It shows that the college signed these exact details and has not cancelled them. It cannot
          tell you whether the college typed the right marks, or whether the person who sent the
          link is the student. Check their identity as you normally would.
        </p>
        <div className="mt-6">
          <ButtonLink href="/register" look="quiet">
            Register your college
          </ButtonLink>
        </div>
      </section>
    </div>
  );
}
