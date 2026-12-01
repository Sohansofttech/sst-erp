"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import styles from "./landing.module.css";

const principles = [
  [
    "01",
    "Institution-Focused Thinking",
    "Solutions built around how educational institutions actually operate.",
  ],
  [
    "02",
    "Connected Workflows",
    "Bring different roles, systems and processes into one coherent platform.",
  ],
  [
    "03",
    "Practical Technology",
    "Choose the right tools for the real need, not technology for its own sake.",
  ],
  [
    "04",
    "Flexible Solutions",
    "Adaptable to different institution types, sizes and operational models.",
  ],
  [
    "05",
    "Integrated Systems",
    "Connect people, data and operations so information flows where it is needed.",
  ],
  [
    "06",
    "Continuous Improvement",
    "Treat launch as a beginning — keep improving through real feedback.",
  ],
];

export function WhyAccordion() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <div className={styles.principleList}>
      {principles.map(([number, title, description], i) => (
        <div
          className={`${styles.principle} ${openIndex === i ? styles.principleOpen : ""}`}
          key={number}
          onClick={() => setOpenIndex(openIndex === i ? null : i)}
          role="button"
          tabIndex={0}
          aria-expanded={openIndex === i}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ")
              setOpenIndex(openIndex === i ? null : i);
          }}
        >
          <span>{number}</span>
          <div>
            <h3>{title}</h3>
            {openIndex === i && <p>{description}</p>}
          </div>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={openIndex === i ? styles.chevronOpen : ""}
          />
        </div>
      ))}
    </div>
  );
}
