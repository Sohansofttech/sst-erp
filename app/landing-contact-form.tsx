"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import styles from "./landing.module.css";

export function ContactForm() {
  const [formData, setFormData] = useState({
    name: "",
    organization: "",
    email: "",
    phone: "",
    enquiryType: "",
    message: "",
  });
  const [status, setStatus] = useState<
    "idle" | "submitting" | "error"
  >("idle");
  const [errors, setErrors] = useState<Record<string, string>>({});

  function validate() {
    const e: Record<string, string> = {};
    if (!formData.name.trim()) e.name = "Full name is required.";
    if (!formData.organization.trim())
      e.organization = "Organization name is required.";
    if (!formData.email.trim()) e.email = "Email address is required.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email))
      e.email = "Please enter a valid email address.";
    if (!formData.enquiryType) e.enquiryType = "Please select an enquiry type.";
    if (!formData.message.trim())
      e.message = "Please tell us how we can help.";
    return e;
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    setErrors({});
    const subject = encodeURIComponent(`SST-ERP enquiry: ${formData.enquiryType}`);
    const body = encodeURIComponent(
      `Name: ${formData.name}\nOrganization: ${formData.organization}\nEmail: ${formData.email}\nPhone: ${formData.phone || "Not provided"}\nEnquiry Type: ${formData.enquiryType}\n\n${formData.message}`
    );
    window.location.href = `mailto:info@sohansoft.in?subject=${subject}&body=${body}`;
    setStatus("idle");
  }

  return (
    <form className={styles.contactForm} onSubmit={handleSubmit} noValidate>
      <div className={styles.formRow}>
        <div className={styles.formField}>
          <label htmlFor="cf-name">
            Full Name <span aria-hidden="true">*</span>
          </label>
          <input
            id="cf-name"
            type="text"
            placeholder="Your full name"
            autoComplete="name"
            value={formData.name}
            onChange={(e) =>
              setFormData((p) => ({ ...p, name: e.target.value }))
            }
          />
          {errors.name && (
            <span className={styles.fieldError}>{errors.name}</span>
          )}
        </div>
        <div className={styles.formField}>
          <label htmlFor="cf-org">
            Organization / Institution <span aria-hidden="true">*</span>
          </label>
          <input
            id="cf-org"
            type="text"
            placeholder="School, college or company name"
            autoComplete="organization"
            value={formData.organization}
            onChange={(e) =>
              setFormData((p) => ({ ...p, organization: e.target.value }))
            }
          />
          {errors.organization && (
            <span className={styles.fieldError}>{errors.organization}</span>
          )}
        </div>
      </div>
      <div className={styles.formRow}>
        <div className={styles.formField}>
          <label htmlFor="cf-email">
            Email Address <span aria-hidden="true">*</span>
          </label>
          <input
            id="cf-email"
            type="email"
            placeholder="you@example.com"
            autoComplete="email"
            value={formData.email}
            onChange={(e) =>
              setFormData((p) => ({ ...p, email: e.target.value }))
            }
          />
          {errors.email && (
            <span className={styles.fieldError}>{errors.email}</span>
          )}
        </div>
        <div className={styles.formField}>
          <label htmlFor="cf-phone">Phone Number</label>
          <input
            id="cf-phone"
            type="tel"
            placeholder="+91 phone number"
            autoComplete="tel"
            value={formData.phone}
            onChange={(e) =>
              setFormData((p) => ({ ...p, phone: e.target.value }))
            }
          />
        </div>
      </div>
      <div className={styles.formField}>
        <label htmlFor="cf-enquiry">
          Enquiry Type <span aria-hidden="true">*</span>
        </label>
        <div className={styles.selectWrap}>
          <select
            id="cf-enquiry"
            value={formData.enquiryType}
            onChange={(e) =>
              setFormData((p) => ({ ...p, enquiryType: e.target.value }))
            }
          >
            <option value="">Select an enquiry type</option>
            <option value="sst-erp-demo">SST-ERP Demo Request</option>
            <option value="erp-enquiry">Education ERP Enquiry</option>
            <option value="custom-software">Custom Software Development</option>
            <option value="general">General Business Enquiry</option>
          </select>
          <ChevronDown
            size={16}
            className={styles.selectArrow}
            aria-hidden="true"
          />
        </div>
        {errors.enquiryType && (
          <span className={styles.fieldError}>{errors.enquiryType}</span>
        )}
      </div>
      <div className={styles.formField}>
        <label htmlFor="cf-message">
          Message <span aria-hidden="true">*</span>
        </label>
        <textarea
          id="cf-message"
          rows={5}
          placeholder="Tell us what you are building, improving or need help with..."
          value={formData.message}
          onChange={(e) =>
            setFormData((p) => ({ ...p, message: e.target.value }))
          }
        />
        {errors.message && (
          <span className={styles.fieldError}>{errors.message}</span>
        )}
      </div>
      <div className={styles.formNote}>
        🔒 Submitting opens your email application with an addressed enquiry.
        You can also contact us directly at{" "}
        <a href="mailto:info@sohansoft.in">info@sohansoft.in</a>.
      </div>
      <button
        type="submit"
        className={styles.buttonWarm}
        disabled={status === "submitting"}
      >
        {status === "submitting" ? (
          "Sending…"
        ) : (
          <>
            Send Enquiry <ArrowRight size={16} aria-hidden="true" />
          </>
        )}
      </button>
    </form>
  );
}
