import { IdCard, Mail, UserRound } from "lucide-react";

export default function AccountProfile({ user }) {
  return <section className="account-profile" aria-labelledby="account-profile-title">
    <div className="account-profile-hero"><span className="account-profile-avatar" aria-hidden="true">{user.name?.trim()?.[0]?.toUpperCase() || "?"}</span><div><p className="dashboard-context">Account profile</p><h2 id="account-profile-title">{user.name}</h2><span className="account-profile-role">{user.role === "teacher" ? "Teacher" : "Student"}</span></div></div>
    <div className="account-profile-details">
      <div><UserRound size={19} aria-hidden="true" /><span><small>Full name</small><strong>{user.name}</strong></span></div>
      <div><Mail size={19} aria-hidden="true" /><span><small>Email address</small><strong>{user.email}</strong></span></div>
      <div><IdCard size={19} aria-hidden="true" /><span><small>Account ID</small><strong className="account-profile-id">{user.userId}</strong></span></div>
      <div><UserRound size={19} aria-hidden="true" /><span><small>Account type</small><strong>{user.role === "teacher" ? "Teacher" : "Student"}</strong></span></div>
    </div>
    <p className="account-profile-help">These details are linked to your EcoGyaan account. Contact your institution if they need to be corrected.</p>
  </section>;
}
