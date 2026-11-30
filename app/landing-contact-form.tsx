"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, Check, ChevronDown } from "lucide-react";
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
    "idle" | "submitting" | "success" | "error"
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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    setErrors({});
    setStatus("submitting");
    // No live submission API configured — simulate acknowledgement
    await new Promise((r) => setTimeout(r, 900));
    setStatus("success");
  }

  if (status === "success") {
    return (
      <div className={styles.formSuccess}>
        <span className={styles.formSuccessIcon}>
          <Check size={28} />
        </span>
        <h3>Thank you for getting in touch.</h3>
        <p>
          We have received your enquiry and will respond as soon as possible.
          You can also reach us directly at{" "}
          <a href="mailto:info@sohansoft.uk">info@sohansoft.uk</a>.
        </p>
        <button
          className={styles.buttonWarm}
          onClick={() => {
            setStatus("idle");
            setFormData({
              name: "",
              organization: "",
              email: "",
              phone: "",
              enquiryType: "",
              message: "",
            });
          }}
        >
          Send another message
        </button>
      </div>
    );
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
            placeholder="+91 or +44 number"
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
        🔒 Your information is kept private and will only be used to respond to
        your enquiry. No live submission API is currently configured — please
        also use the contact channels below to reach us directly.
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
