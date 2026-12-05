import { useState } from "react";
import { FaMapMarkerAlt, FaPhone, FaEnvelope, FaClock, FaExclamationCircle, FaBuilding, FaCheckCircle } from "react-icons/fa";
import api from "../services/api";
import toast from "react-hot-toast";
import { useTenantBrand } from "../context/TenantBrandContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

function FieldError({ msg }) {
  if (!msg) return null;
  return (
    <div className="flex items-center gap-1.5 mt-1.5 px-3 py-1.5 bg-red-50 border border-red-200 rounded-lg">
      <FaExclamationCircle className="text-red-500 text-xs flex-shrink-0" />
      <p className="text-xs text-red-600 font-medium">{msg}</p>
    </div>
  );
}

export default function Contact() {
  const { platform, tenant } = useTenantBrand();
  useDocumentTitle(tenant.isConfigured ? "Contact" : "Partner Inquiry", tenant.isConfigured ? "store" : "platform");

  const [form, setForm] = useState({ name: "", email: "", phone: "", company: "", subject: "", message: "" });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const f = (k) => (e) => {
    const val = e.target.value;
    setForm((prev) => ({ ...prev, [k]: val }));
    if (errors[k]) setErrors((prev) => ({ ...prev, [k]: validateField(k, val) }));
  };

  const validateField = (k, val) => {
    if (k === "name" && !val.trim()) return "Your name is required.";
    if (k === "email") {
      if (!val.trim()) return "Email address is required.";
      if (!/\S+@\S+\.\S+/.test(val)) return "Enter a valid email address.";
    }
    if (k === "subject" && !val) return "Please select a subject.";
    if (k === "message" && !val.trim()) return "Message cannot be empty.";
    return "";
  };

  const validateAll = () => {
    const required = ["name", "email", "subject", "message"];
    const newErrors = {};
    required.forEach((k) => {
      const msg = validateField(k, form[k]);
      if (msg) newErrors[k] = msg;
    });
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateAll()) return;
    setSubmitting(true);
    try {
      await api.post("/storefront/inquiries", {
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || undefined,
        company: form.company.trim() || undefined,
        subject: form.subject,
        message: form.message.trim(),
      });
      toast.success("Inquiry sent cleanly.");
      setForm({ name: "", email: "", phone: "", company: "", subject: "", message: "" });
      setErrors({});
      setSubmitted(true);
    } catch (err) {
      const msg =
        err.response?.data?.errors?.[0]?.message ||
        err.response?.data?.message ||
        "Failed to submit inquiry. Please try again.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass = (k) =>
    `input ${errors[k] ? "border-red-400 bg-red-50/30 focus:border-red-500 focus:ring-red-100" : ""}`;

  const contacts = [
    {
      icon: FaBuilding,
      title: tenant.isConfigured ? "Storefront Identity" : "Platform Workspace",
      text: tenant.isConfigured
        ? `${tenant.name}${tenant.drugLicenseNumber ? `\nLicense: ${tenant.drugLicenseNumber}` : ""}`
        : `${platform.name} Multi-Tenant SaaS\n${platform.tagline}`,
      color: "bg-primary-light text-primary",
    },
    {
      icon: FaMapMarkerAlt,
      title: "Address",
      text: tenant.isConfigured && tenant.formattedAddress
        ? tenant.formattedAddress
        : "Configured per pharmacy tenant onboarding settings",
      color: "bg-secondary-light text-secondary-dark",
    },
    {
      icon: FaPhone,
      title: "Support Line",
      text: tenant.isConfigured && tenant.contact.phone
        ? tenant.contact.phone
        : "Configured independently by each pharmacy tenant",
      color: "bg-primary-light text-primary",
    },
    {
      icon: FaEnvelope,
      title: "Contact Channel",
      text: tenant.isConfigured && tenant.contact.email
        ? tenant.contact.email
        : "Direct tenant email populates automatically per pharmacy",
      color: "bg-secondary-light text-secondary-dark",
    },
    {
      icon: FaClock,
      title: "Operating Hours",
      text: tenant.contact.hours,
      color: "bg-slate-100 text-slate-700",
    },
  ];

  return (
    <div className="bg-slate-50">
      <div className="bg-primary-dark bg-architectural-grid text-white py-14 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <p className="text-xs font-bold uppercase tracking-wider text-accent-bright mb-2">
            {tenant.isConfigured ? tenant.name : platform.name}
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mb-2">
            {tenant.isConfigured ? "Contact Storefront" : "Partner Inquiry"}
          </h1>
          <p className="text-slate-300 text-sm sm:text-base max-w-xl">
            {tenant.isConfigured
              ? `Direct buyer inquiry channel for ${tenant.name}.`
              : "Connect regarding pharmacy onboarding, distributor workflows, or storefront configuration."}
          </p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16 grid lg:grid-cols-[1fr_1.15fr] gap-10 lg:gap-14 items-start">
        <div className="space-y-4">
          <h2 className="text-2xl font-bold text-slate-900">Contact &amp; Tenant Configuration</h2>
          <p className="text-slate-500 text-sm sm:text-base mb-6">
            Pharmacy addresses and direct support numbers stay strictly tenant-scoped.
          </p>

          {contacts.map((c) => (
            <div key={c.title} className="bg-white border border-slate-200/80 rounded-xl p-4 flex items-start gap-4 shadow-saas-sm">
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center text-base flex-shrink-0 ${c.color}`}>
                <c.icon />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-slate-900 text-sm">{c.title}</h3>
                <p className="text-slate-500 text-sm whitespace-pre-line mt-0.5">{c.text}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-6 sm:p-8 shadow-saas-md">
          <h3 className="font-bold text-xl mb-6 text-slate-900">Send a Message</h3>
          {submitted ? (
            <div className="py-10 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-xl bg-secondary-light border border-secondary/20 flex items-center justify-center">
                <FaCheckCircle className="text-2xl text-secondary" />
              </div>
              <h4 className="font-bold text-lg text-slate-900">Inquiry Recorded</h4>
              <p className="text-sm text-slate-500 max-w-sm mx-auto">
                Your message has been logged for {tenant.isConfigured ? tenant.name : platform.name}.
              </p>
              <button type="button" onClick={() => setSubmitted(false)} className="btn-outline">
                Send Another Message
              </button>
            </div>
          ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label className="label">Name <span className="text-red-500">*</span></label>
              <input value={form.name} onChange={f("name")} onBlur={(e) => setErrors((p) => ({ ...p, name: validateField("name", e.target.value) }))} className={inputClass("name")} placeholder="Your full name" />
              <FieldError msg={errors.name} />
            </div>

            <div>
              <label className="label">Email <span className="text-red-500">*</span></label>
              <input type="email" inputMode="email" value={form.email} onChange={f("email")} onBlur={(e) => setErrors((p) => ({ ...p, email: validateField("email", e.target.value) }))} className={inputClass("email")} placeholder="you@company.com" />
              <FieldError msg={errors.email} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Phone <span className="text-slate-400 font-normal normal-case">(optional)</span></label>
                <input type="tel" inputMode="numeric" value={form.phone} onChange={f("phone")} className="input" placeholder="10-digit mobile number" />
              </div>
              <div>
                <label className="label">Organization <span className="text-slate-400 font-normal normal-case">(optional)</span></label>
                <input value={form.company} onChange={f("company")} className="input" placeholder="Your pharmacy / clinic" />
              </div>
            </div>

            <div>
              <label className="label">Subject <span className="text-red-500">*</span></label>
              <select value={form.subject} onChange={f("subject")} onBlur={(e) => setErrors((p) => ({ ...p, subject: validateField("subject", e.target.value) }))} className={inputClass("subject")}>
                <option value="">Select a subject</option>
                <option>Product Enquiry</option>
                <option>Pricing &amp; Discounts</option>
                <option>Partnership / Registration</option>
                <option>Order Issue</option>
                <option>Other</option>
              </select>
              <FieldError msg={errors.subject} />
            </div>

            <div>
              <label className="label">Message <span className="text-red-500">*</span></label>
              <textarea value={form.message} onChange={f("message")} onBlur={(e) => setErrors((p) => ({ ...p, message: validateField("message", e.target.value) }))} className={inputClass("message")} rows="4" placeholder="Tell us how we can help..." />
              <FieldError msg={errors.message} />
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full py-3 text-sm disabled:opacity-60">
              {submitting ? "Sending..." : "Send Message →"}
            </button>
          </form>
          )}
        </div>
      </div>
    </div>
  );
}
