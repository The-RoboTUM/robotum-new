// Round profile photo, or initials. Pass size and text size via className.
import clsx from "clsx";

function initialsOf(name) {
  const parts = (name ?? "").split(/\s+/).filter(Boolean);
  const ends = parts.length > 1 ? [parts[0], parts.at(-1)] : parts;
  return ends.map((part) => part[0].toUpperCase()).join("");
}

export default function MemberAvatar({ name, url, className }) {
  if (url) {
    return (
      <img
        src={url}
        alt=""
        className={clsx("shrink-0 rounded-full object-cover", className)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={clsx(
        "flex shrink-0 items-center justify-center rounded-full bg-white/10 font-semibold text-white/70",
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
