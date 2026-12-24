// "Your areas: Software, SLAM (change in your profile)"
import { Link } from "react-router-dom";
import { LINK_CLASS } from "@components/admin/profile/profileUi";

export default function ProfileAreas({ areas }) {
  const link = (text) => (
    <Link to="/admin/profile#profile-skills" className={LINK_CLASS}>
      {text}
    </Link>
  );

  if (areas.length === 0) {
    return (
      <>
        No technical fields in your profile yet, so there is nothing to match
        you with. {link("Add them in your profile")}
      </>
    );
  }
  return (
    <>
      Your areas: <span className="text-white">{areas.join(", ")}</span> (
      {link("change in your profile")})
    </>
  );
}
