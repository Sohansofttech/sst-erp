import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  Building2,
  Check,
  Cloud,
  Code2,
  GraduationCap,
  LayoutDashboard,
  Layers3,
  Network,
  School,
  ShieldCheck,
  Sparkles,
  Users,
  UsersRound,
  Workflow,
} from "lucide-react";
import styles from "./landing.module.css";
import { MobileNav } from "./landing-mobile-nav";
import { ContactForm } from "./landing-contact-form";
import { WhyAccordion } from "./landing-why-accordion";

// ─── SEO Metadata ─────────────────────────────────────────────────────────────

export const metadata: Metadata = {
  metadataBase: new URL("https://ssterp.in"),
  title: "Sohan Soft Tech | Education ERP & Software Solutions",
  description:
    "Sohan Soft Tech develops education ERP platforms, school and college management solutions, learning management systems and custom software applications.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "Sohan Soft Tech | Education ERP & Software Solutions",
    description:
      "One platform for every part of your institution. SST-ERP connects students, teachers, academics and administration.",
    url: "https://ssterp.in",
    siteName: "Sohan Soft Tech",
    type: "website",
    images: ["/sohan_logo.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: "Sohan Soft Tech | Education ERP & Software Solutions",
    description:
      "Education ERP platforms, school and college management solutions, and custom software from Sohan Soft Tech.",
    images: ["/sohan_logo.png"],
  },
  robots: { index: true, follow: true },
};

// ─── Data ─────────────────────────────────────────────────────────────────────

const services = [
  {
    icon: GraduationCap,
    title: "Education ERP Solutions",
    description:
      "Integrated education ERP platforms connecting students, teachers and institutional administration through one centralized system.",
    featured: true,
    badge: "Featured service",
  },
  {
    icon: School,
    title: "School & College Management Systems",
    description:
      "Digital management solutions for admissions, student records, attendance, examinations and academic administration.",
    featured: false,
    badge: null,
  },
  {
    icon: BookOpenCheck,
    title: "Learning Management Systems (LMS)",
    description:
      "Digital learning environments supporting teachers, students, educational resources and academic activities.",
    featured: false,
    badge: null,
  },
  {
    icon: Building2,
    title: "Multi-Institution Management",
    description:
      "Centralized platforms designed to manage multiple institutions with independent environments and connected administration.",
    featured: false,
    badge: null,
  },
  {
    icon: Code2,
    title: "Custom Software Development",
    description:
      "Purpose-built software applications tailored to business requirements, operational needs and unique workflows.",
    featured: false,
    badge: null,
  },
  {
    icon: Cloud,
    title: "Cloud & API Integrations",
    description:
      "Connected cloud solutions and API integrations that enable seamless communication between applications and services.",
    featured: false,
    badge: null,
  },
];

const portals = [
  {
    icon: Users,
    id: "student",
    label: "Student & Parent Portal",
    href: "/login?role=student",
    description:
      "Access relevant student information, academic progress, attendance records and institutional updates — all in one place.",
  },
  {
    icon: BookOpenCheck,
    id: "teacher",
    label: "Teacher Portal",
    href: "/login?role=teacher",
    description:
      "Supports teacher responsibilities including academic activities, student management and classroom-related workflows.",
  },
  {
    icon: LayoutDashboard,
    id: "admin",
    label: "Institution Admin Portal",
    href: "/login?role=admin",
    description:
      "Manage institutional operations, user accounts, academic administration, fees and daily workflows from a central dashboard.",
  },
  {
    icon: ShieldCheck,
    id: "super-admin",
    label: "Super Admin Portal",
    href: "/login?role=super-admin",
    description:
      "Centralized platform administration covering institution management, subscriptions, configurations and platform-level operations.",
  },
];

const journey = [
  ["01", "Discover", "Understand requirements, context and the real need."],
  ["02", "Plan", "Define the solution, workflows and project scope."],
  ["03", "Design", "Create intuitive user experiences and system architecture."],
  ["04", "Build", "Develop functional, well-structured software solutions."],
  ["05", "Test", "Validate functionality, usability and expected behaviour."],
  ["06", "Launch", "Deploy the solution with a supported, considered release."],
  [
    "07",
    "Improve",
    "Continue refining based on real-world feedback and use.",
  ],
];

// ─── Static sub-components ────────────────────────────────────────────────────

function ErpInterfacePreview() {
  return (
    <div className={styles.interfaceWrap}>
      <div className={styles.interfaceGlow} />
      <div className={styles.heroDarkWindow}>
        <div className={styles.heroDarkBar}>
          <div className={styles.heroBarLeft}>
            <div className={styles.windowDots}>
              <i /><i /><i />
            </div>
            <span className={styles.heroEventsBtn}>Events</span>
            <span className={styles.heroBarTitle}>SST-ERP Dashboard</span>
          </div>
          <div className={styles.heroAiBadge}>
            <span className={styles.heroAiDot} />
            <span>AI Powered</span>
          </div>
        </div>

        <div className={styles.heroDashboardBody}>
          <div className={styles.heroMetricRow}>
            <div className={styles.heroMetricCard}>
              <div className={styles.heroMetricHead}>
                <span className={styles.heroMetricLabel}>Students</span>
                <span className={`${styles.heroMetricPill} ${styles.pillGreen}`}>↗ +12%</span>
              </div>
              <strong className={styles.heroMetricVal}>1,245</strong>
            </div>

            <div className={styles.heroMetricCard}>
              <div className={styles.heroMetricHead}>
                <span className={styles.heroMetricLabel}>Fee Collection</span>
                <span className={`${styles.heroMetricPill} ${styles.pillBlue}`}>● On track</span>
              </div>
              <strong className={styles.heroMetricVal}>98%</strong>
            </div>

            <div className={styles.heroMetricCard}>
              <div className={styles.heroMetricHead}>
                <span className={styles.heroMetricLabel}>Attendance</span>
                <span className={`${styles.heroMetricPill} ${styles.pillTeal}`}>● Today</span>
              </div>
              <strong className={styles.heroMetricVal}>94%</strong>
            </div>
          </div>

          <div className={styles.heroWeeklyChart}>
            <div className={styles.heroChartHead}>
              <div className={styles.heroChartTitle}>
                <span>Weekly Overview</span>
                <span className={styles.heroBadgeSmall}>3 new</span>
              </div>
              <span className={styles.heroChartLink}>View All</span>
            </div>
            <div className={styles.heroChartBars}>
              {[
                { day: "Mon", h: 62 },
                { day: "Tue", h: 78 },
                { day: "Wed", h: 70 },
                { day: "Thu", h: 88 },
                { day: "Fri", h: 96 },
                { day: "Sat", h: 65 },
                { day: "Sun", h: 42 },
              ].map(({ day, h }) => (
                <div key={day} className={styles.heroBarCol}>
                  <div className={styles.heroBarFill} style={{ height: `${h}%` }} />
                  <span className={styles.heroBarLabel}>{day}</span>
                </div>
              ))}
            </div>
          </div>

          <div className={styles.heroSystemBar}>
            <div className={styles.heroSystemPill}>
              <Sparkles size={11} aria-hidden="true" />
              <span>AI Assistant</span>
            </div>
            <div className={styles.heroSystemPill}>
              <span className={styles.heroOnlineDot} />
              <span>All Systems Online</span>
            </div>
          </div>
        </div>
      </div>
      <p className={styles.previewCaption}>
        Illustrative interface concept — real-time school operating system view.
      </p>
    </div>
  );
}

function StudentPortalPreview() {
  return (
    <div className={styles.portalMockup}>
      <div className={styles.mockupHead}>
        <span className={styles.mockupTitle}>Student &amp; Parent Panel</span>
        <span className={styles.mockupTag}>Grade 10-A</span>
      </div>
      <div className={styles.mockupRow}>
        <div className={styles.mockupTile}>
          <small>Attendance</small>
          <strong>96%</strong>
        </div>
        <div className={styles.mockupTile}>
          <small>GPA / Marks</small>
          <strong>3.9 / 4.0</strong>
        </div>
      </div>
      <div className={styles.mockupNotice}>
        <span>📢 Next: Physics Lecture · 10:30 AM</span>
      </div>
    </div>
  );
}

function TeacherPortalPreview() {
  return (
    <div className={styles.portalMockup}>
      <div className={styles.mockupHead}>
        <span className={styles.mockupTitle}>Teacher Workspace</span>
        <span className={styles.mockupTag}>Active Session</span>
      </div>
      <div className={styles.mockupRow}>
        <div className={styles.mockupTile}>
          <small>Today&apos;s Classes</small>
          <strong>Grade 10A, 9B</strong>
        </div>
        <div className={styles.mockupTile}>
          <small>Syllabus Track</small>
          <strong>92% Complete</strong>
        </div>
      </div>
      <div className={styles.mockupNotice}>
        <span>✓ Attendance recorded for Period 1</span>
      </div>
    </div>
  );
}

function InstitutionAdminPortalPreview() {
  return (
    <div className={styles.portalMockup}>
      <div className={styles.mockupHead}>
        <span className={styles.mockupTitle}>Institution Console</span>
        <span className={styles.mockupTag}>Apex Public School</span>
      </div>
      <div className={styles.mockupRow}>
        <div className={styles.mockupTile}>
          <small>Students / Staff</small>
          <strong>1,420 / 84</strong>
        </div>
        <div className={styles.mockupTile}>
          <small>Fee Collected</small>
          <strong>94% (₹42.8L)</strong>
        </div>
      </div>
      <div className={styles.mockupNotice}>
        <span>📊 Department Attendance: Primary 96%, Sec 94%</span>
      </div>
    </div>
  );
}

function SuperAdminPortalPreview() {
  return (
    <div className={`${styles.portalMockup} ${styles.portalMockupDark}`}>
      <div className={styles.mockupHead}>
        <span className={styles.mockupTitle}>Sohan Soft Tech Console</span>
        <span className={styles.mockupTag}>Platform Super Admin</span>
      </div>
      <div className={styles.mockupRow}>
        <div className={styles.mockupTile}>
          <small>Active Campuses</small>
          <strong>18 Campuses</strong>
        </div>
        <div className={styles.mockupTile}>
          <small>System Health</small>
          <strong>99.98% Uptime</strong>
        </div>
      </div>
      <div className={styles.mockupNotice}>
        <span>🔒 Central multi-institution governance active</span>
      </div>
    </div>
  );
}

function InstitutionWorkflowDiagram() {
  return (
    <div
      className={styles.workflowEcosystem}
      role="img"
      aria-label="SST-ERP Institutional Workflow &amp; Architecture Ecosystem Diagram"
    >
      <div className={styles.workflowEcosystemHead}>
        <span className={styles.workflowBadge}>Connected Ecosystem</span>
        <span className={styles.workflowEcosystemTitle}>
          SST-ERP Institution Workflow
        </span>
      </div>

      <div className={styles.workflowCenterHub}>
        <div className={styles.workflowHubLogo}>
          <Layers3 size={24} aria-hidden="true" />
        </div>
        <strong>SST-ERP Education Platform</strong>
        <small>Centralized institutional workflow engine &amp; unified data backbone</small>
      </div>

      <div className={styles.workflowNodesGrid}>
        <div className={styles.workflowNodeCard}>
          <div className={styles.workflowNodeHead}>
            <span className={styles.workflowNodeIcon}>
              <School size={16} aria-hidden="true" />
            </span>
            <strong>Schools &amp; Campuses</strong>
          </div>
          <div className={styles.workflowPillsWrap}>
            <span className={styles.workflowPill}>Student Enrollment</span>
            <span className={styles.workflowPill}>Timetable Management</span>
            <span className={styles.workflowPill}>Examination System</span>
            <span className={styles.workflowPill}>Staff Management</span>
            <span className={styles.workflowPill}>CBSE+ Integration</span>
            <span className={styles.workflowPill}>Performance Tracking</span>
          </div>
        </div>

        <div className={styles.workflowNodeCard}>
          <div className={styles.workflowNodeHead}>
            <span className={styles.workflowNodeIcon}>
              <GraduationCap size={16} aria-hidden="true" />
            </span>
            <strong>Teachers &amp; Faculty</strong>
          </div>
          <div className={styles.workflowPillsWrap}>
            <span className={styles.workflowPill}>Attendance Tracking</span>
            <span className={styles.workflowPill}>Lesson Planning</span>
            <span className={styles.workflowPill}>Assessments &amp; Grading</span>
            <span className={styles.workflowPill}>Student Progress</span>
            <span className={styles.workflowPill}>Communication</span>
            <span className={styles.workflowPill}>Professional Development</span>
          </div>
        </div>

        <div className={styles.workflowNodeCard}>
          <div className={styles.workflowNodeHead}>
            <span className={styles.workflowNodeIcon}>
              <Users size={16} aria-hidden="true" />
            </span>
            <strong>Students</strong>
          </div>
          <div className={styles.workflowPillsWrap}>
            <span className={styles.workflowPill}>Attendance Records</span>
            <span className={styles.workflowPill}>Academic Records</span>
            <span className={styles.workflowPill}>Scholarships</span>
            <span className={styles.workflowPill}>Certificates</span>
            <span className={styles.workflowPill}>Learning Resources</span>
            <span className={styles.workflowPill}>Career Guidance</span>
          </div>
        </div>

        <div className={styles.workflowNodeCard}>
          <div className={styles.workflowNodeHead}>
            <span className={styles.workflowNodeIcon}>
              <UsersRound size={16} aria-hidden="true" />
            </span>
            <strong>Parents &amp; Guardians</strong>
          </div>
          <div className={styles.workflowPillsWrap}>
            <span className={styles.workflowPill}>Child Progress</span>
            <span className={styles.workflowPill}>Fee Payments</span>
            <span className={styles.workflowPill}>Announcements</span>
            <span className={styles.workflowPill}>Parent Meetings</span>
            <span className={styles.workflowPill}>Digital Receipts</span>
            <span className={styles.workflowPill}>Direct Inquiries</span>
          </div>
        </div>
      </div>

      <div className={styles.benefitsBox}>
        <div className={styles.benefitsHead}>
          <ShieldCheck size={16} aria-hidden="true" />
          <span>Platform Capabilities &amp; Institutional Benefits</span>
        </div>
        <div className={styles.benefitsGrid}>
          {[
            "Unified Platform",
            "Real-Time Data",
            "Secure & Reliable",
            "Scalable Architecture",
            "Data-Driven Decisions",
            "Better Outcomes",
          ].map((benefit) => (
            <div key={benefit} className={styles.benefitItem}>
              <Check size={13} aria-hidden="true" />
              <span>{benefit}</span>
            </div>
          ))}
        </div>
      </div>

      <div className={styles.workflowFooterBar}>
        <span className={styles.workflowTag}>State-Wide Multi-Campus Support</span>
        <span className={styles.workflowTag}>Biometric &amp; RFID Ready</span>
        <span className={styles.workflowTag}>Cloud-Native &amp; ISO Aligned</span>
        <span className={styles.workflowTag}>Role-Based Security</span>
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function HomePage() {
  return (
    <div className={styles.site}>
      <a className={styles.skipLink} href="#main-content">
        Skip to content
      </a>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Organization",
                name: "Sohan Soft Tech",
                url: "https://ssterp.in",
                logo: "https://ssterp.in/sohan_logo.png",
                description:
                  "Sohan Soft Tech develops education ERP platforms, school and college management solutions, learning management systems and custom software applications.",
                contactPoint: [
                  {
                    "@type": "ContactPoint",
                    contactType: "customer support",
                    email: "info@sohansoft.in",
                    telephone: "+91 08047289513",
                    areaServed: "IN",
                    availableLanguage: ["English"],
                  },
                ],
              },
              {
                "@type": "SoftwareApplication",
                name: "SST-ERP",
                applicationCategory: "EducationalApplication",
                operatingSystem: "Web",
                description:
                  "A unified education ERP platform connecting students, teachers, academics, and administration.",
              },
            ],
          }),
        }}
      />

      {/* ── SECTION 01 – Header / Nav ── */}
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link className={styles.brand} href="/" aria-label="Sohan Soft Tech home">
            <Image
              src="/sohan_logo.png"
              alt=""
              width={46}
              height={46}
              priority
              className={styles.logo}
            />
            <span className={styles.brandText}>
              <strong>Sohan Soft Tech</strong>
              <small>Technology with purpose</small>
            </span>
          </Link>
          <nav className={styles.nav} aria-label="Main navigation">
            <Link href="#home">Home</Link>
            <Link href="#about">About</Link>
            <Link href="#services">Solutions</Link>
            <Link href="#erp">SST-ERP</Link>
            <Link href="#work">Our Work</Link>
            <Link href="#contact">Contact</Link>
          </nav>
          <div className={styles.headerActions}>
            <Link className={styles.headerExplore} href="#erp">
              Explore SST-ERP <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
            <Link className={styles.headerPortal} href="#contact">
              Request a Demo <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <MobileNav />
        </div>
      </header>

      <main id="main-content">
        {/* ── SECTION 02 – Hero ── */}
        <section className={styles.hero} id="home">
          <div className={styles.heroGrid} aria-hidden="true" />
          <div className={styles.heroInner}>
            <div className={styles.heroCopy}>
              <p className={styles.heroEyebrow}>
                <span /> THE SCHOOL OPERATING SYSTEM <i /> EDUCATION ERP <i />{" "}
                DIGITAL SOLUTIONS
              </p>
              <h1>
                One platform. <span>Every part</span> of your institution.
              </h1>
              <p className={styles.heroText}>
                <strong>Run your entire school from one intelligent platform.</strong>
                <br />
                <br />
                Manage students, teachers, academics and administration through
                one connected education ERP platform.
                <br />
                <br />
                Sohan Soft Tech builds technology solutions that simplify
                complex workflows, connect people and help institutions operate
                more efficiently.
              </p>
              <div className={styles.heroActions}>
                <Link className={styles.buttonPrimary} href="#erp">
                  Explore SST-ERP <ArrowRight size={17} aria-hidden="true" />
                </Link>
                <Link className={styles.buttonGhost} href="#contact">
                  Request a Demo <ArrowUpRight size={16} aria-hidden="true" />
                </Link>
              </div>
              <div className={styles.heroSignature}>
                <span className={styles.signatureLine} />
                <span>Education technology. Practical outcomes.</span>
              </div>
            </div>
            <ErpInterfacePreview />
          </div>
          <div className={styles.heroBottom}>
            <span>From a clear idea</span>
            <i />
            <span>to connected education technology</span>
            <Link href="#about">
              Discover Sohan Soft Tech{" "}
              <ArrowDownRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* ── SECTION 03 – About ── */}
        <section className={styles.aboutSection} id="about">
          <div className={styles.sectionContainer}>
            <div className={styles.aboutGrid}>
              <div className={styles.aboutHeading}>
                <p className={styles.kicker}>01 / About Sohan Soft Tech</p>
                <h2>
                  Good technology starts with <em>understanding.</em>
                </h2>
              </div>
              <div className={styles.aboutCopy}>
                <p className={styles.aboutLead}>
                  We turn everyday complexity into digital systems people can
                  understand and use.
                </p>
                <p>
                  At Sohan Soft Tech, we focus on understanding business
                  requirements, institutional workflows and operational
                  challenges before building technology solutions.
                </p>
                <p>
                  From education management platforms to custom software
                  applications, we bring people, processes and technology
                  together to create meaningful digital experiences.
                </p>
                <div className={styles.aboutPoints}>
                  {[
                    "Understand real-world requirements",
                    "Build around practical workflows",
                    "Connect systems and people",
                    "Improve through continuous development",
                  ].map((pt) => (
                    <div key={pt} className={styles.aboutPoint}>
                      <Check size={14} aria-hidden="true" />
                      <span>{pt}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className={styles.aboutSignature}>
              <div>
                <span>PEOPLE</span>
                <i />
                <span>PROCESS</span>
                <i />
                <span>TECHNOLOGY</span>
              </div>
              <p>
                Start with the real-world need.
                <br />
                <strong>Build for what comes next.</strong>
              </p>
              <span className={styles.aboutStamp}>
                SST<span>®</span>
              </span>
            </div>
          </div>
        </section>

        {/* ── SECTION 04 – Services ── */}
        <section className={styles.servicesSection} id="services">
          <div className={styles.sectionContainer}>
            <div className={styles.sectionIntro}>
              <div>
                <p className={styles.kicker}>02 / Our Services</p>
                <h2>
                  Tools for your
                  <br />
                  <em>next step.</em>
                </h2>
              </div>
              <p>
                We create technology solutions that simplify institutional
                operations, connect workflows and help organizations move
                forward.
              </p>
            </div>
            <div className={styles.serviceGrid}>
              {services.map(({ icon: Icon, title, description, featured, badge }, index) => (
                <article
                  className={`${styles.serviceCard} ${featured ? styles.serviceCardFeatured : ""}`}
                  key={title}
                >
                  <div className={styles.serviceCardTop}>
                    <span className={styles.serviceIcon}>
                      <Icon size={20} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <span>0{index + 1}</span>
                  </div>
                  {badge && <span className={styles.featuredBadge}>{badge}</span>}
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <div className={styles.serviceCardHeader}>
                    <span className={styles.serviceRule} />
                    <span className={styles.serviceCardArrow}>
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ── SECTION 05 – SST-ERP Product Showcase ── */}
        <section className={styles.erpSection} id="erp">
          <div className={styles.erpBackdrop} aria-hidden="true" />
          <div className={`${styles.sectionContainer} ${styles.erpGrid}`}>
            <div className={styles.erpCopy}>
              <p className={styles.kickerLight}>
                03 / SST-ERP — Education Management Platform
              </p>
              <div className={styles.erpWordmark}>
                <span className={styles.erpMark}>
                  <Layers3 size={19} aria-hidden="true" />
                </span>
                <span>SST-ERP</span>
                <small>EDUCATION MANAGEMENT</small>
              </div>
              <h2>
                Make room for
                <br />
                <em>better learning.</em>
              </h2>
              <p className={styles.erpSubhead}>
                Manage everything in one connected platform.
              </p>
              <p>
                SST-ERP brings academic, administrative and institutional
                workflows together in a unified education management platform.
                Designed to support schools, PU colleges and educational
                institutions, the platform connects different stakeholders
                through dedicated portals and centralized management.
              </p>
              <div className={styles.erpPills}>
                <span>PU Colleges</span>
                <span>Schools</span>
                <span>Academies</span>
                <span>Montessori</span>
              </div>
              <ul className={styles.erpBenefits}>
                <li>
                  <Check size={15} aria-hidden="true" /> Student and Parent
                  Management
                </li>
                <li>
                  <Check size={15} aria-hidden="true" /> Teacher Management
                </li>
                <li>
                  <Check size={15} aria-hidden="true" /> Academic Administration
                </li>
                <li>
                  <Check size={15} aria-hidden="true" /> Attendance and
                  Examination Management
                </li>
                <li>
                  <Check size={15} aria-hidden="true" /> Learning Management
                </li>
                <li>
                  <Check size={15} aria-hidden="true" /> Institution Management
                </li>
              </ul>
              <div className={styles.erpActions}>
                <Link className={styles.buttonPrimary} href="/institution">
                  Access Institution Portal{" "}
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link className={styles.erpTextLink} href="#contact">
                  Request a Product Demo{" "}
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>
            <ErpInterfacePreview />
          </div>
        </section>

        {/* ── SECTION 06 – Four ERP Portals ── */}
        <section className={styles.portalsSection} id="portals">
          <div className={styles.sectionContainer}>
            <div className={styles.sectionIntro}>
              <div>
                <p className={styles.kicker}>04 / Connected ERP Portals</p>
                <h2>
                  Technology that fits
                  <br />
                  <em>your institution.</em>
                </h2>
              </div>
              <p>
                Every stakeholder has different responsibilities. SST-ERP brings
                them together through dedicated portals designed around their
                needs.
              </p>
            </div>
            <div className={styles.portalsGrid}>
              {portals.map(({ icon: Icon, id, label, href, description }) => (
                <article className={styles.portalCard} key={id}>
                  <div className={styles.portalCardIcon}>
                    <Icon size={22} aria-hidden="true" />
                  </div>
                  <h3>{label}</h3>
                  <p>{description}</p>
                  {id === "student" && <StudentPortalPreview />}
                  {id === "teacher" && <TeacherPortalPreview />}
                  {id === "admin" && <InstitutionAdminPortalPreview />}
                  {id === "super-admin" && <SuperAdminPortalPreview />}
                  <Link className={styles.portalAccessLink} href={href}>
                    Access Portal <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </article>
              ))}
            </div>
            <div className={styles.portalsCtaWrap}>
              <Link className={styles.portalsCtaLink} href="#erp">
                Discover the SST-ERP platform <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>

        {/* ── SECTION 07 – Development Process ── */}
        <section className={styles.approachSection} id="approach">
          <div className={styles.sectionContainer}>
            <div className={styles.approachHeader}>
              <div>
                <p className={styles.kicker}>05 / Our Development Process</p>
                <h2>
                  From first question
                  <br />
                  to <em>what&apos;s next.</em>
                </h2>
              </div>
              <p>
                Every successful digital solution starts with understanding the
                problem and ends with continuous improvement.
              </p>
            </div>
            <ol className={styles.journey}>
              {journey.map(([number, title, description], index) => (
                <li className={styles.journeyStep} key={number}>
                  <div className={styles.journeyPoint}>
                    <span>{number}</span>
                    <i
                      className={
                        index === journey.length - 1 ? styles.lastPoint : ""
                      }
                    />
                  </div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ── SECTION 08 – Architecture ── */}
        <section className={styles.archSection} id="architecture">
          <div className={styles.sectionContainer}>
            <div className={styles.archLayout}>
              <div className={styles.archCopy}>
                <p className={styles.kicker}>06 / Platform Architecture</p>
                <h2>
                  Built around real
                  <br />
                  <em>institution workflows.</em>
                </h2>
                <p>
                  Educational institutions need more than disconnected software
                  tools. SST-ERP is designed around a connected platform
                  architecture that brings different institutional roles and
                  operations into one ecosystem.
                </p>
                <ul className={styles.archFeatures}>
                  <li>
                    <Check size={14} aria-hidden="true" /> Multi-institution
                    support
                  </li>
                  <li>
                    <Check size={14} aria-hidden="true" /> Dedicated
                    institutional environments
                  </li>
                  <li>
                    <Check size={14} aria-hidden="true" /> Role-based access and
                    permissions
                  </li>
                  <li>
                    <Check size={14} aria-hidden="true" /> Connected portals and
                    workflows
                  </li>
                  <li>
                    <Check size={14} aria-hidden="true" /> Centralized platform
                    administration
                  </li>
                </ul>
              </div>
              <InstitutionWorkflowDiagram />
            </div>
          </div>
        </section>

        {/* ── SECTION 09 – Why Sohan Soft Tech ── */}
        <section className={styles.whySection} id="why">
          <div className={styles.sectionContainer}>
            <div className={styles.whyGrid}>
              <div className={styles.whyHeading}>
                <p className={styles.kickerLight}>07 / Why Sohan Soft Tech</p>
                <h2>
                  Clear thinking.
                  <br />
                  <em>Considered delivery.</em>
                </h2>
                <p>
                  We believe good software is not just about writing code. It is
                  about understanding people, solving real problems and creating
                  solutions that work in everyday environments.
                </p>
                <span className={styles.whySignature}>
                  Sohan Soft Tech <i /> Technology with purpose
                </span>
              </div>
              <WhyAccordion />
            </div>
          </div>
        </section>

        {/* ── SECTION 10 – Contact / CTA ── */}
        <section className={styles.contactSection} id="contact">
          <div className={styles.sectionContainer}>
            <div className={styles.contactPanel}>
              <div className={styles.contactMain}>
                <p className={styles.kicker}>08 / Get in Touch</p>
                <h2>
                  What would you like
                  <br />
                  to <em>make possible?</em>
                </h2>
                <p>
                  Whether you are looking for an education ERP, a custom
                  software solution or a technology partner, let&apos;s discuss
                  how we can help.
                </p>
                <div className={styles.contactActions}>
                  <a
                    className={styles.buttonPrimary}
                    href="/contact"
                  >
                    Request a Demo{" "}
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </a>
                  <a
                    className={styles.buttonDarkOutline}
                    href="mailto:info@sohansoft.in"
                  >
                    Talk to Our Team{" "}
                    <ArrowRight size={16} aria-hidden="true" />
                  </a>
                </div>
                <div className={styles.contactDetails}>
                  <div className={styles.contactDetail}>
                    <span className={styles.contactRegion}>
                      INDIA ENQUIRIES
                    </span>
                    <strong>SOHANSOFT TECHNOLOGIES PRIVATE LIMITED</strong>
                    <a
                      href="/contact"
                    >
                      Open contact page{" "}
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                    <a href="tel:+918047289513">08047289513</a>
                    <span>Monday to Saturday, 10:00 AM to 7:00 PM</span>
                  </div>
                  <div className={styles.contactDetail}>
                    <span className={styles.contactRegion}>SUPPORT EMAIL</span>
                    <a href="mailto:info@sohansoft.in">info@sohansoft.in</a>
                    <span>Koramangala, Bangalore, Karnataka, India</span>
                  </div>
                </div>
              </div>
              <div className={styles.contactFormWrap}>
                <h3 className={styles.formTitle}>Send us a message</h3>
                <ContactForm />
              </div>
            </div>
          </div>
        </section>

        {/* ── SECTION 11 – Work ── */}
        <section className={styles.workSection} id="work">
          <div className={styles.sectionContainer}>
            <div className={styles.workHeader}>
              <div>
                <p className={styles.kicker}>09 / Selected Work</p>
                <h2>
                  Built around real
                  <br />
                  <em>institution workflows.</em>
                </h2>
              </div>
              <p>
                One connected platform for the different people, processes and
                needs found across education.
              </p>
            </div>
            <article className={styles.workCard}>
              <div className={styles.workCopy}>
                <span className={styles.workLabel}>
                  <span /> FEATURED PRODUCT / EDUCATION
                </span>
                <h3>SST-ERP</h3>
                <p className={styles.workLead}>
                  A multi-institution education management platform.
                </p>
                <p>
                  Designed for colleges, schools and Montessori institutions and
                  academies — with tenant-aware administration, subscriptions
                  and role-based portals.
                </p>
                <div className={styles.workMeta}>
                  <span>PRODUCT</span>
                  <i />
                  <span>EDUCATION TECHNOLOGY</span>
                  <i />
                  <span>WEB PLATFORM</span>
                </div>
                <Link className={styles.inlineLink} href="#erp">
                  Explore the platform{" "}
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>
              <div
                className={styles.workConcept}
                aria-hidden="true"
                role="presentation"
              >
                <div className={styles.workConceptHead}>
                  <span /><span /><span />
                  <b>SST-ERP / WORKSPACE MAP</b>
                </div>
                <div className={styles.workConceptContent}>
                  <div className={styles.workConceptRail}>
                    <i /><i /><i /><i /><i />
                  </div>
                  <div className={styles.workConceptCanvas}>
                    <span className={styles.workCanvasLabel}>
                      INSTITUTION OPERATIONS
                    </span>
                    <div className={styles.workNodeMain}>
                      <Layers3 size={19} />
                      <b>
                        One institution
                        <br />
                        workspace
                      </b>
                    </div>
                    <div className={`${styles.workNode} ${styles.workNodeA}`}>
                      <UsersRound size={15} />
                      <span>People</span>
                    </div>
                    <div className={`${styles.workNode} ${styles.workNodeB}`}>
                      <BookOpenCheck size={15} />
                      <span>Academics</span>
                    </div>
                    <div className={`${styles.workNode} ${styles.workNodeC}`}>
                      <ShieldCheck size={15} />
                      <span>Access</span>
                    </div>
                    <div className={`${styles.workNode} ${styles.workNodeD}`}>
                      <Workflow size={15} />
                      <span>Operations</span>
                    </div>
                    <svg
                      viewBox="0 0 440 250"
                      className={styles.workLines}
                      fill="none"
                      aria-hidden="true"
                    >
                      <path d="M220 125L90 64M220 125L350 64M220 125L90 190M220 125L350 190" />
                    </svg>
                  </div>
                </div>
                <div className={styles.workConceptFoot}>
                  <span>PRODUCT CONCEPT</span>
                  <span>EDUCATION MANAGEMENT</span>
                </div>
              </div>
            </article>
          </div>
        </section>
      </main>

      {/* ── SECTION 11 – Footer ── */}
      <footer className={styles.footer}>
        <div className={styles.sectionContainer}>
          <div className={styles.footerTop}>
            <Link
              className={styles.brand}
              href="/"
              aria-label="Sohan Soft Tech home"
            >
              <Image
                src="/sohan_logo.png"
                alt=""
                width={40}
                height={40}
                className={styles.logo}
              />
              <span className={styles.brandText}>
                <strong>Sohan Soft Tech</strong>
                <small>Technology with purpose</small>
              </span>
            </Link>
            <p>
              Sohan Soft Tech builds digital solutions that connect people,
              processes and technology.
            </p>
          </div>
          <div className={styles.footerColumns}>
            <div className={styles.footerCol}>
              <strong>Company</strong>
              <Link href="#about">About Us</Link>
              <Link href="#services">Our Services</Link>
              <Link href="#work">Our Work</Link>
              <Link href="#contact">Contact</Link>
            </div>
            <div className={styles.footerCol}>
              <strong>Our Solutions</strong>
              <Link href="#erp">SST-ERP</Link>
              <Link href="#erp">Education ERP</Link>
              <Link href="#services">Custom Software</Link>
              <Link href="#services">Cloud Integrations</Link>
            </div>
            <div className={styles.footerCol}>
              <strong>Portals</strong>
              <Link href="/login?role=super-admin">Super Admin</Link>
              <Link href="/login?role=admin">Institution Admin</Link>
              <Link href="/login?role=student">Student Portal</Link>
              <Link href="/login?role=teacher">Teacher Portal</Link>
            </div>
          </div>
          <div className={styles.footerBottom}>
            <span>&copy; 2026 SOHANSOFT TECHNOLOGIES PRIVATE LIMITED</span>
            <div>
              <Link href="#about">About</Link>
              <Link href="#services">Services</Link>
              <Link href="#work">Our Work</Link>
              <Link href="/privacy-policy">Privacy Policy</Link>
              <Link href="/terms-and-conditions">Terms &amp; Conditions</Link>
              <Link href="/refund-cancellation">Refund &amp; Cancellation</Link>
              <Link href="/contact">Contact Us</Link>
            </div>
            <span>Software &middot; Systems &middot; Digital products</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
