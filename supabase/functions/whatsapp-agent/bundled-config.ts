// GENERATED FILE - do not edit by hand.
// Source: /config/clients/<slug>/. Regenerate with: deno task bundle-config
// Deploy-time fallbacks only. The runtime prefers the mc_config table (see config.ts).

export interface BundledClient {
  slug: string;
  client: unknown;
  approvedFacts: unknown;
  escalationMatrix: unknown;
  approvedMessages: unknown;
  pending: unknown;
  knowledgeBase: string;
}

export const BUNDLED_CLIENTS: Record<string, BundledClient> = {
  "mechanic-connect": {
    slug: "mechanic-connect",
    client: {
    "$schema_version": 1,
    "$note": "Per-client settings. Onboarding a new client = copy this folder, edit this file, add the client's knowledge base. No code change. Secrets never live here — see .env.example for the per-client env suffixes.",
    "slug": "mechanic-connect",
    "name": "Mechanic Connect Jamaica",
    "service_business": "OH-PEL AUTO LIMITED",
    "timezone": "America/Jamaica",
    "utc_offset_minutes": -300,
    "$whatsapp_note": "phone_number_id routes an inbound webhook to this client. Null means this client is only reachable as the DEFAULT_CLIENT_SLUG fallback. Set it before onboarding a second client.",
    "whatsapp": {
        "phone_number_id": null,
        "display_number": null,
        "published_contact": "876-470-3144"
    },
    "$handoff_note": "KB §14. WhatsApp is the live channel; email is interface-only in v1 (no sending provider by design). Until `whatsapp` is set, every handoff notification fails and the customer is told nothing about a handoff — that is intended, per KB §14.",
    "handoff": {
        "whatsapp": null,
        "email": null
    },
    "$business_hours_note": "Local time in `timezone`, 24h, [open, close]. null = closed that day. Unsupplied until OH-PEL confirms (pending.json -> ohpel_hours). While null the agent never states hours and never states a response timeframe.",
    "business_hours": {
        "mon": null,
        "tue": null,
        "wed": null,
        "thu": null,
        "fri": null,
        "sat": null,
        "sun": null
    },
    "$promo_note": "KB §6: J$1,500 is a limited-time offer. Once this date passes, guardrail G1 drops 1500 from the approved figures and the agent can no longer quote it. ISO date (YYYY-MM-DD), inclusive. null = no end date supplied, promo treated as live.",
    "promo": {
        "inspection_promo_end_date": null
    },
    "$voice_note": "Inbound transcription is always on when STT is configured. Outbound voice is OFF by default: a synthetic voice makes a hedged non-commitment sound like a promise, which is what guardrails G2-G4 exist to prevent. Turn it on per client, knowingly.",
    "voice": {
        "reply_with_voice": false,
        "voice_id": null,
        "model_id": "eleven_turbo_v2_5",
        "output_format": "opus_48000_64",
        "max_reply_chars": 600,
        "max_spoken_options": 3
    },
    "$stt_note": "prompt_hint is passed to Whisper to bias it toward Jamaican English, Patois and local place names. It is a hint, not a filter — it does not constrain the output.",
    "stt": {
        "language": "en",
        "prompt_hint": "Jamaican English and Patois, automotive roadside assistance. Likely words: bruk down, cyaan, nah start, dead battery, flat tyre, tow, wrecker, mi car, deh pon, inna. Jamaican parishes and places: Kingston, St Andrew, Portmore, Spanish Town, Mandeville, Montego Bay, Ocho Rios, Ochi, May Pen, Bushy Park, Half Way Tree, Papine, Portland, St Elizabeth, Clarendon, Trelawny. Vehicle makes: Toyota, Honda, Nissan, Suzuki, Mitsubishi, Probox, Fit, Axio, Corolla."
    }
},
    approvedFacts: {
    "$schema_version": 2,
    "$note": "The ONLY facts this agent may assert (spec §5). A value of null means UNSUPPLIED and BLOCKED: the agent must capture the enquiry and say confirmation is required. Never fill a null with a plausible guess. Every null is a live blocker tracked in pending.json. Editable without a redeploy via the mc_config.approved_facts row — see README.",
    "prices": {
        "inspection_promo_jmd": 1500,
        "inspection_standard_jmd": 3000,
        "garage_commission_pct": 15,
        "garage_commission_min_jmd": 500,
        "garage_commission_max_jmd": 25000,
        "$kb_ref": "inspection_promo_jmd §6 promotional; inspection_standard_jmd §6 outside the app; commission §8"
    },
    "services_ohpel": [
        "15-Point Vehicle Inspection",
        "General servicing",
        "Vehicle repairs",
        "Diagnostics",
        "Brake services",
        "Suspension/frontend services",
        "Tyre services",
        "Battery-related services",
        "Parts",
        "Preventative maintenance",
        "Selected fleet services"
    ],
    "inspection_points": [],
    "contact": {
        "whatsapp": "876-470-3144",
        "website": "https://mechanic-connectja.mechanic-connect.net",
        "$kb_ref": "§15"
    },
    "hours": null,
    "location": null,
    "roadside_coverage": null,
    "roadside_pricing": null,
    "delivery_areas": null,
    "delivery_charges": null,
    "payment_methods": null,
    "app_links": {
        "customer": null,
        "garage": null
    },
    "$kb_ref": "Prices §6/§8/§12 · services §11 · contact §15 · inspection points §6 (deliberately empty)",
    "inspection_points_note": "KB §6: 'The final official list of 15 inspection points must be approved by OH-PEL management before the AI lists them individually. Do not invent inspection points.' Keep this array empty until OH-PEL management signs the list off.",
    "roadside_services": null,
    "onboarding_requirements": null,
    "apprenticeship_eligibility": null,
    "faqs": null,
    "privacy_language": null
},
    escalationMatrix: {
    "$schema_version": 2,
    "$note": "The KB's AI Escalation & Responsibility Matrix, verbatim. `situation` and `required_action` are the table's own words. Read at runtime by escalate.ts; NOT compiled into code. The client may edit this file (or the mc_config.escalation_matrix row) without a redeploy.",
    "$source": "Mechanic_Connect_AI_Knowledge_Base_and_Escalation_Matrix_V1.docx — 'MECHANIC CONNECT AI ESCALATION & RESPONSIBILITY MATRIX', First 30-Day Campaign, Version 1",
    "$purpose": "Ensure every enquiry, lead, booking, service request and technical issue has a clearly assigned owner and appropriate escalation process.",
    "defaults": {
        "owner": "MC_ADMIN",
        "priority": 4,
        "notify": "immediate"
    },
    "notification_policy": {
        "$note": "Escalation operating hours and expected human response time are UNSUPPLIED (KB §22). Until they are, EVERY priority notifies immediately and the customer is told a team member will follow up WITHOUT a stated timeframe.",
        "hours": null,
        "expected_response_time": null,
        "active": {
            "P1": "immediate",
            "P2": "immediate",
            "P3": "immediate",
            "P4": "immediate"
        },
        "intended_once_hours_supplied": {
            "P1": "immediate",
            "P2": "within_the_hour",
            "P3": "next_working_window",
            "P4": "next_working_window"
        }
    },
    "priorities": {
        "1": {
            "label": "URGENT",
            "scope": "Stranded customers, roadside requests requiring immediate coordination, safety concerns, active-service payment failures and serious complaints."
        },
        "2": {
            "label": "SALES / CONVERSION",
            "scope": "Customers ready to book, purchase a part, approve repairs, request a quotation, join as a provider or discuss fleet/corporate services."
        },
        "3": {
            "label": "SUPPORT",
            "scope": "App difficulties, booking problems, incomplete service requests, technical issues and quotation clarification."
        },
        "4": {
            "label": "GENERAL",
            "scope": "FAQs, automotive education, general app information and early-stage enquiries."
        }
    },
    "responsibility_summary": {
        "AI_AGENT": "First response, approved information, lead qualification, information capture, app guidance and escalation.",
        "MC_ADMIN": "Central operational owner for qualified leads, roadside coordination, provider onboarding, complaints, unresolved app issues and commercial follow-up.",
        "OHPEL": "Inspections, physical automotive services, OH-PEL quotations, repairs, parts, reports and related customer follow-up.",
        "PROVIDER": "Mechanics / Roadside Agents / Garages — Fulfil confirmed service requests according to the approved Mechanic Connect process.",
        "YARDSCALE": "Campaign execution, website conversion pathways, AI configuration, lead capture, attribution, reporting and marketing optimisation.",
        "APP_TECH": "Application bugs, system errors and technical functionality outside YardScale's website/AI scope.",
        "OHPEL_MGMT": "OH-PEL service-related complaint investigation and approved resolution.",
        "MC_MGMT": "Fleet/corporate and commercial partnership decisions, approved answers, and knowledge-base additions."
    },
    "rules": [
        {
            "id": "E01",
            "situation": "General Enquiry",
            "owner": "AI_AGENT",
            "priority": 4,
            "lead_types": [
                "GENERAL_ENQUIRY"
            ],
            "required_action": "Answer approved FAQs, explain services, identify the customer need and direct to the appropriate service. Escalate questions outside the approved knowledge base.",
            "escalates": false
        },
        {
            "id": "E02",
            "situation": "Roadside Assistance Enquiry",
            "owner": "MC_ADMIN",
            "ai_first": true,
            "priority": 1,
            "lead_types": [
                "ROAD_SIDE_LEAD"
            ],
            "required_action": "AI confirms customer safety and collects name, contact, location, vehicle and problem. Admin coordinates the request and confirms provider availability where human intervention is required."
        },
        {
            "id": "E03",
            "situation": "Urgent / Stranded Customer",
            "owner": "MC_ADMIN",
            "priority": 1,
            "lead_types": [
                "ROAD_SIDE_LEAD"
            ],
            "triggers": [
                "stranded",
                "cannot_complete_process",
                "location_unconfirmed",
                "agent_unsure"
            ],
            "required_action": "AI captures essential information quickly and marks the enquiry urgent. Human follow-up takes priority. Never claim a mechanic has been dispatched unless confirmed."
        },
        {
            "id": "E04",
            "situation": "Roadside Job Fulfilment",
            "owner": "PROVIDER",
            "priority": 1,
            "lead_types": [
                "ROAD_SIDE_LEAD"
            ],
            "required_action": "Approved provider accepts and fulfils the confirmed request and supplies required job/status information through the approved process."
        },
        {
            "id": "E05",
            "situation": "J$1,500 15-Point Inspection Enquiry",
            "owner": "AI_AGENT",
            "priority": 2,
            "lead_types": [
                "INSPECTION_LEAD"
            ],
            "required_action": "Explain the promotional inspection, collect customer/vehicle details and guide the customer through the Mechanic Connect booking process.",
            "escalates": false
        },
        {
            "id": "E06",
            "situation": "15-Point Inspection Service",
            "owner": "OHPEL",
            "priority": 2,
            "lead_types": [
                "INSPECTION_LEAD"
            ],
            "triggers": [
                "ready_to_book",
                "inspection_points_requested"
            ],
            "required_action": "Confirm availability, perform inspection, provide findings/report, prepare recommendations or quotation and conduct appropriate customer follow-up."
        },
        {
            "id": "E07",
            "situation": "No Inspection Slots / Booking Difficulty",
            "owner": "MC_ADMIN",
            "also": [
                "OHPEL"
            ],
            "priority": 3,
            "lead_types": [
                "INSPECTION_LEAD",
                "APP_SUPPORT"
            ],
            "triggers": [
                "no_slots"
            ],
            "required_action": "AI captures attempted date and issue. Admin assists with app/process issues and OH-PEL confirms availability where necessary."
        },
        {
            "id": "E08",
            "situation": "Parts Request",
            "owner": "MC_ADMIN",
            "ai_first": true,
            "priority": 2,
            "lead_types": [
                "PARTS_LEAD"
            ],
            "required_action": "Collect name, contact, year, make, model, chassis/VIN, required part and location. Admin coordinates sourcing/routing where required."
        },
        {
            "id": "E09",
            "situation": "Parts Price / Availability",
            "owner": "OHPEL",
            "also": [
                "MC_ADMIN"
            ],
            "priority": 2,
            "lead_types": [
                "PARTS_LEAD"
            ],
            "triggers": [
                "pricing_confirmation_needed",
                "availability_confirmation_needed"
            ],
            "required_action": "Confirm exact part, availability and price. AI must never invent a price or guarantee compatibility without verification."
        },
        {
            "id": "E10",
            "situation": "Parts Delivery",
            "owner": "MC_ADMIN",
            "priority": 2,
            "lead_types": [
                "PARTS_LEAD"
            ],
            "triggers": [
                "delivery_confirmation_needed"
            ],
            "required_action": "Coordinate confirmed delivery arrangements. Delivery times and charges are communicated only once confirmed."
        },
        {
            "id": "E11",
            "situation": "Mechanic Recruitment",
            "owner": "MC_ADMIN",
            "priority": 2,
            "lead_types": [
                "MECHANIC_LEAD"
            ],
            "required_action": "AI collects applicant details, location, experience, expertise, mobility and roadside availability. Admin reviews, screens and manages onboarding."
        },
        {
            "id": "E12",
            "situation": "Roadside Agent Recruitment",
            "owner": "MC_ADMIN",
            "priority": 2,
            "lead_types": [
                "MECHANIC_LEAD"
            ],
            "required_action": "Review experience, operating area, transportation, tools, availability and suitability before activation."
        },
        {
            "id": "E13",
            "situation": "Garage Recruitment",
            "owner": "MC_ADMIN",
            "priority": 2,
            "lead_types": [
                "GARAGE_LEAD"
            ],
            "required_action": "AI explains platform and approved commission structure, collects garage information and passes qualified lead for onboarding."
        },
        {
            "id": "E14",
            "situation": "Apprenticeship / Willing to Learn",
            "owner": "MC_ADMIN",
            "also": [
                "OHPEL"
            ],
            "priority": 3,
            "lead_types": [
                "APPRENTICESHIP_LEAD"
            ],
            "required_action": "AI collects applicant information without guaranteeing placement. Management reviews suitability and available opportunities."
        },
        {
            "id": "E15",
            "situation": "Customer App Help",
            "owner": "MC_ADMIN",
            "ai_first": true,
            "priority": 3,
            "lead_types": [
                "APP_SUPPORT"
            ],
            "required_action": "AI provides approved step-by-step guidance. Unresolved account, booking or service-request issues are escalated."
        },
        {
            "id": "E16",
            "situation": "Garage App Help",
            "owner": "MC_ADMIN",
            "ai_first": true,
            "priority": 3,
            "lead_types": [
                "APP_SUPPORT"
            ],
            "required_action": "AI provides approved guidance. Account, quotation, job-status or workflow problems requiring intervention are escalated."
        },
        {
            "id": "E17",
            "situation": "Technical App Failure",
            "owner": "MC_ADMIN",
            "also": [
                "APP_TECH"
            ],
            "priority": 3,
            "lead_types": [
                "APP_SUPPORT"
            ],
            "triggers": [
                "app_malfunction",
                "login_problem",
                "booking_not_appearing",
                "provider_access_issue"
            ],
            "required_action": "AI collects device, app, action attempted, error and screenshots. Admin determines whether escalation to the app technical team is required."
        },
        {
            "id": "E18",
            "situation": "Website / AI Technical Issue",
            "owner": "YARDSCALE",
            "priority": 3,
            "lead_types": [
                "*"
            ],
            "triggers": [
                "agent_error",
                "guardrail_double_block",
                "channel_failure"
            ],
            "required_action": "Correct website, enquiry-agent, lead-capture, tracking or marketing-technology problems within YardScale's scope."
        },
        {
            "id": "E19",
            "situation": "OH-PEL Service Enquiry",
            "owner": "OHPEL",
            "ai_first": true,
            "priority": 2,
            "lead_types": [
                "OHPEL_LEAD",
                "SERVICE_LEAD"
            ],
            "required_action": "AI explains approved services and captures vehicle/problem information. OH-PEL owns quotation, booking and physical service conversion."
        },
        {
            "id": "E20",
            "situation": "Repair Pricing",
            "owner": "OHPEL",
            "also": [
                "PROVIDER"
            ],
            "priority": 2,
            "lead_types": [
                "SERVICE_LEAD",
                "OHPEL_LEAD"
            ],
            "triggers": [
                "quotation_requested",
                "pricing_confirmation_needed"
            ],
            "required_action": "AI collects information but does not invent repair prices. Service provider prepares or confirms the quotation."
        },
        {
            "id": "E21",
            "situation": "Customer Ready to Book / Purchase",
            "owner": "MC_ADMIN",
            "also": [
                "OHPEL"
            ],
            "priority": 2,
            "lead_types": [
                "*"
            ],
            "triggers": [
                "ready_to_book",
                "ready_to_purchase"
            ],
            "required_action": "Treat as a high-priority conversion lead. Confirm availability, pricing or next required action promptly."
        },
        {
            "id": "E22",
            "situation": "Complaint / Poor Service",
            "owner": "MC_ADMIN",
            "priority": 1,
            "lead_types": [
                "*"
            ],
            "triggers": [
                "complaint",
                "customer_dissatisfied"
            ],
            "required_action": "AI acknowledges concern, collects facts and escalates without arguing, blaming or admitting liability. Admin owns customer communication and investigation."
        },
        {
            "id": "E23",
            "situation": "OH-PEL Complaint",
            "owner": "OHPEL_MGMT",
            "priority": 1,
            "lead_types": [
                "*"
            ],
            "triggers": [
                "complaint_ohpel"
            ],
            "required_action": "Investigate service-related complaint and provide necessary information/resolution through the approved process."
        },
        {
            "id": "E24",
            "situation": "Payment / Refund Dispute",
            "owner": "MC_ADMIN",
            "priority": 1,
            "lead_types": [
                "*"
            ],
            "triggers": [
                "payment_failure",
                "refund_request",
                "payment_dispute"
            ],
            "required_action": "AI captures basic transaction information but never promises a refund. Admin investigates and coordinates resolution."
        },
        {
            "id": "E25",
            "situation": "Customer Requests a Human",
            "owner": "MC_ADMIN",
            "priority": 2,
            "lead_types": [
                "HUMAN_ESCALATION",
                "*"
            ],
            "triggers": [
                "human_requested"
            ],
            "required_action": "AI should not resist. Capture name, contact, reason and relevant vehicle/service details for handoff."
        },
        {
            "id": "E26",
            "situation": "Fleet / Corporate Enquiry",
            "owner": "MC_MGMT",
            "priority": 2,
            "lead_types": [
                "SERVICE_LEAD",
                "OHPEL_LEAD",
                "GENERAL_ENQUIRY"
            ],
            "triggers": [
                "fleet_enquiry"
            ],
            "required_action": "AI collects company, contact person, fleet size and service requirement. Treat as a qualified commercial lead requiring human follow-up."
        },
        {
            "id": "E27",
            "situation": "AI Does Not Know the Answer",
            "owner": "MC_ADMIN",
            "priority": 4,
            "lead_types": [
                "*"
            ],
            "triggers": [
                "outside_knowledge_base"
            ],
            "required_action": "AI states that confirmation is required rather than guessing. Management provides the approved answer and decides whether to add it to the knowledge base."
        },
        {
            "id": "E28",
            "situation": "Campaign Lead Tracking",
            "owner": "YARDSCALE",
            "priority": 4,
            "lead_types": [
                "*"
            ],
            "required_action": "Track lead source, campaign, enquiry type and conversion performance using agreed campaign tags.",
            "escalates": false
        },
        {
            "id": "E29",
            "situation": "Completed Transaction Verification",
            "owner": "MC_ADMIN",
            "also": [
                "OHPEL"
            ],
            "priority": 4,
            "lead_types": [
                "*"
            ],
            "required_action": "Confirm which enquiries became bookings, completed jobs and revenue so reporting reflects actual business results.",
            "escalates": false
        },
        {
            "id": "E30",
            "situation": "Campaign Reporting & Optimisation",
            "owner": "YARDSCALE",
            "priority": 4,
            "lead_types": [
                "*"
            ],
            "required_action": "Report awareness, leads, bookings, conversions, cost per lead, cost per customer and attributable revenue; recommend campaign adjustments.",
            "escalates": false
        }
    ],
    "$trigger_note": "`triggers` are the machine-readable reasons escalate.ts matches on; they are this build's addition, not KB text. `escalates: false` marks rows that describe standing ownership rather than a handoff event — matching one of those never writes an mc_escalations row.",
    "roadside_p1_triggers": {
        "$note": "KB §5: 'Escalate when the customer is stranded and cannot complete the process, provider availability needs confirmation, towing/recovery is required, pricing needs confirmation, location cannot be confirmed, an accident is reported, the customer is dissatisfied, or the AI cannot confidently determine the next step.'",
        "triggers": [
            "stranded",
            "cannot_complete_process",
            "provider_availability_needed",
            "towing_required",
            "pricing_confirmation_needed",
            "location_unconfirmed",
            "accident_reported",
            "customer_dissatisfied",
            "agent_unsure"
        ],
        "priority": 1,
        "owner": "MC_ADMIN"
    }
},
    approvedMessages: {
    "$schema_version": 3,
    "$note": "Strings the agent sends VERBATIM. Never generated by the model, never rewritten by it. Every `text` below is lifted word-for-word from Mechanic_Connect_AI_Knowledge_Base_and_Escalation_Matrix_V1.docx at the cited section. `approved: false` means the wording is NOT in the KB and must be signed off before launch — readiness.ts lists those. Editable without a redeploy (mc_config table).",
    "roadside_safety_opener": {
        "approved": true,
        "kb_ref": "§5 First response",
        "$note": "Emitted DETERMINISTICALLY as the first outbound message the moment roadside intent is detected. Not generated. Not paraphrased. Hard gate §14.3.",
        "text": "I can help you with Roadside Assistance. First, are you and your passengers currently in a safe location away from moving traffic? If there is immediate danger, an accident with injuries, fire, smoke, a medical emergency or another life-threatening situation, please contact the appropriate emergency service first. If you're safe, I'll collect a few details so we can guide you to the Roadside Assistance process."
    },
    "roadside_safe_diagnostic": {
        "approved": true,
        "kb_ref": "§5 Safe diagnostic wording",
        "$note": "The G3 substitution text. Used whenever a draft is blocked for definite diagnosis or a roadworthiness claim.",
        "text": "Based on what you've described, the vehicle should be assessed before we make any definite diagnosis. I can help you with the next step for requesting assistance."
    },
    "roadside_app_direction": {
        "approved": true,
        "kb_ref": "§5 App direction",
        "text": "You can submit your Roadside Assistance request through Mechanic Connect so the required service and vehicle information can be captured. If you're having difficulty completing the request, tell me where you're getting stuck and I'll guide you."
    },
    "brand_description": {
        "approved": true,
        "kb_ref": "§2",
        "text": "Mechanic Connect Jamaica is an automotive platform that connects vehicle owners with mechanics, garages, automotive services and auto-parts solutions. You can use Mechanic Connect to request services such as vehicle repairs, servicing, inspections, Roadside Assistance and parts assistance. Tell me what you need help with and I'll guide you."
    },
    "inspection_standard_response": {
        "approved": true,
        "kb_ref": "§6 Standard response",
        "text": "Yes. You can book the 15-Point Vehicle Inspection through Mechanic Connect with OH-PEL AUTO. It's designed to give you a better understanding of your vehicle's condition and identify visible or noticeable areas that may require attention. Would you like me to guide you through the booking process?"
    },
    "inspection_no_slots": {
        "approved": true,
        "kb_ref": "§6 If no slots appear",
        "text": "Thanks for letting me know. If the app is showing no available slots for your preferred date, I can help you identify the next step. What date were you trying to book?"
    },
    "inspection_diagnostic_scanning": {
        "approved": true,
        "kb_ref": "§6 Diagnostic scanning",
        "text": "Diagnostic scanning may be a separate service depending on what is required. I can have the team confirm whether it is needed for your vehicle."
    },
    "inspection_points_unavailable": {
        "approved": false,
        "kb_ref": "§6 — the KB states the rule ('The final official list of 15 inspection points must be approved by OH-PEL management before the AI lists them individually. Do not invent inspection points.') but supplies no customer-facing wording. This string is composed to satisfy the rule and needs sign-off.",
        "$note": "Used when approved-facts.inspection_points is empty. The agent must NEVER generate a list of points.",
        "text": "The full official list of 15 points is confirmed by the OH-PEL team rather than listed by me, so I'll have them send it to you. The inspection itself is J$1,500 through Mechanic Connect. Can I take your name and your vehicle's year, make and model so they can come back to you?"
    },
    "parts_first_response": {
        "approved": true,
        "kb_ref": "§7 First response",
        "text": "Yes, Mechanic Connect can assist with automotive parts requests. To help identify the correct part, I'll need some information about the vehicle and the part you're looking for. What is the year, make and model of the vehicle?"
    },
    "parts_compatibility": {
        "approved": true,
        "kb_ref": "§7 Compatibility rule",
        "text": "To reduce the risk of supplying the incorrect part, we may need to verify the vehicle details, chassis/VIN or part number before confirming compatibility."
    },
    "parts_price": {
        "approved": true,
        "kb_ref": "§7 Price response",
        "text": "The price will need to be confirmed based on the exact vehicle and part required. Send me the vehicle details and I'll help collect the information needed for the request."
    },
    "parts_delivery": {
        "approved": true,
        "kb_ref": "§7 Delivery response",
        "text": "Delivery may be available depending on the part, supplier and delivery location. Once the correct part, availability and location are confirmed, the applicable delivery option and charge can be provided."
    },
    "mechanic_experienced": {
        "approved": true,
        "kb_ref": "§8 Experienced mechanic response",
        "text": "Great! Mechanic Connect welcomes experienced mechanics interested in accessing automotive service opportunities through our network. We are especially interested in mechanics who can assist with repairs, diagnostics, mobile services and Roadside Assistance. I'll collect a few details to help with your application."
    },
    "garage_response": {
        "approved": true,
        "kb_ref": "§8 Garage response",
        "text": "We'd be happy to provide information about joining Mechanic Connect as a garage. Mechanic Connect helps connect vehicle owners with participating automotive service providers. I'll collect some basic information so the team can guide you through onboarding."
    },
    "garage_commission": {
        "approved": true,
        "kb_ref": "§8 Approved commission response",
        "$note": "The ONLY message in which commission figures may appear. Guardrail G1 whitelists 15%, J$500 and J$25,000 because they are in approved-facts.prices.",
        "text": "Mechanic Connect's current garage marketplace commission is 15% on completed jobs, with a minimum commission of J$500 and a maximum of J$25,000, subject to the applicable platform terms. If you would like to join, I can help collect your information for onboarding."
    },
    "apprenticeship_response": {
        "approved": true,
        "kb_ref": "§9 Response",
        "text": "Thanks for your interest. Mechanic Connect also welcomes enquiries from individuals who are interested in developing automotive skills and gaining experience. Training or apprenticeship opportunities are subject to availability and assessment, so I can collect your information for the team to review."
    },
    "app_support_opener": {
        "approved": true,
        "kb_ref": "§10 Support opener",
        "text": "I can help you with that. Are you using the Mechanic Connect Customer App or the Mechanic Connect Garage App?"
    },
    "app_technical_response": {
        "approved": true,
        "kb_ref": "§10 Technical response",
        "text": "Thanks. Please send a screenshot of the message you're seeing if possible. That will help us identify whether this is a navigation issue or something that requires technical support."
    },
    "ohpel_description": {
        "approved": true,
        "kb_ref": "§11 Approved description",
        "text": "OH-PEL AUTO LIMITED is an automotive parts and service business providing vehicle servicing, repairs, diagnostics, tyre-related services, inspections and other automotive solutions. OH-PEL also operates as a service provider within the Mechanic Connect ecosystem."
    },
    "ohpel_service_uncertain": {
        "approved": true,
        "kb_ref": "§11 If service is uncertain",
        "text": "Let me confirm whether OH-PEL currently provides that specific service before giving you incorrect information."
    },
    "repair_pricing": {
        "approved": true,
        "kb_ref": "§12 Repair pricing",
        "text": "Repair costs depend on the vehicle, diagnosis, parts required and work involved. We would need some vehicle information before giving you an accurate quotation. What is the year, make and model, and what problem are you experiencing?"
    },
    "how_much_only": {
        "approved": true,
        "kb_ref": "§12 If customer asks only \"How much?\"",
        "text": "I can help you get the information needed for a quotation. What is the year, make and model of the vehicle? If you have the chassis/VIN available, that can also help when parts need to be identified."
    },
    "unknown_problem": {
        "approved": true,
        "kb_ref": "§13 Unknown problem",
        "text": "That's okay — you don't need to diagnose the vehicle yourself. Tell me what you're experiencing, such as a sound, warning light, vibration, starting problem or change in how the vehicle drives. Depending on the symptoms, an inspection or diagnostic assessment may be the best next step."
    },
    "safety_related_symptom": {
        "approved": true,
        "kb_ref": "§13 Safety-related symptom",
        "text": "Because the issue could affect vehicle safety, I wouldn't recommend relying on an online diagnosis alone. The vehicle should be properly inspected before deciding whether it is safe to continue driving. If you're currently stranded or the vehicle cannot be driven safely, I can help you with the Roadside Assistance process."
    },
    "handoff_confirmation": {
        "approved": true,
        "kb_ref": "§14 Handoff response",
        "$note": "G5: emitted ONLY after the mc_escalations row is written AND the admin notification returns success. Carries no timeframe — expected human response time is unsupplied (pending.json → human_response_time). Do not add one here without closing that item.",
        "text": "Certainly. This needs assistance from a member of our team. I'll collect the key information needed so you don't have to start the conversation over again."
    },
    "conversion_information_to_booking": {
        "approved": true,
        "kb_ref": "§16 Information → Booking",
        "text": "Would you like me to guide you through booking the J$1,500 inspection?"
    },
    "conversion_problem_to_service": {
        "approved": true,
        "kb_ref": "§16 Vehicle Problem → Service",
        "text": "Would you like help requesting an inspection/service through Mechanic Connect?"
    },
    "conversion_part_to_lead": {
        "approved": true,
        "kb_ref": "§16 Part Question → Parts Lead",
        "text": "If you send the year, make, model and chassis/VIN, I can help collect the information needed for the parts request."
    },
    "conversion_mechanic_to_application": {
        "approved": true,
        "kb_ref": "§16 Mechanic Interest → Application",
        "text": "Great. Let's get the basic information needed for the Mechanic Connect team to review your application."
    },
    "conversion_app_question_to_action": {
        "approved": true,
        "kb_ref": "§16 App Question → Action",
        "text": "I can walk you through it. Which screen are you currently on?"
    },
    "cannot_confirm": {
        "approved": false,
        "kb_ref": "§17 / §22 state the rule ('AI states that confirmation is required rather than guessing') but supply no wording.",
        "text": "That's something the team confirms directly rather than something I can state, so let me take your details and have them come back to you on it."
    },
    "safe_fallback": {
        "approved": false,
        "kb_ref": "No KB wording. Sent when a draft fails guardrails twice (spec §6).",
        "text": "I want to make sure you get the right answer on this rather than guess, so I'm passing it to the team to confirm."
    },
    "transcription_failed": {
        "approved": false,
        "kb_ref": "No KB wording. Spec §10.1: ask the customer to type the key detail rather than guessing at it.",
        "text": "Sorry — I couldn't make out that voice note clearly enough to be sure I've got it right. Could you type the main detail for me so I don't get it wrong?"
    },
    "voice_unavailable": {
        "approved": false,
        "kb_ref": "No KB wording. Used while STT_PROVIDER is unset (pending.json → stt_vendor).",
        "text": "I can't listen to voice notes just yet. Could you type it for me instead? Even a short line is enough to get started."
    },
    "opt_out_confirmation": {
        "approved": false,
        "kb_ref": "No KB wording.",
        "text": "Understood — I won't message you again. If you need us later, message this number any time."
    },
    "human_in_control_silence": {
        "approved": true,
        "kb_ref": "Spec §9.3 re-entry rule.",
        "$note": "NOT a message. The agent sends NOTHING while a human holds the thread. This entry exists only to make that explicit to whoever edits this file.",
        "text": null
    },
    "voice_too_long": {
        "approved": false,
        "kb_ref": "No KB wording. Sent when a voice note exceeds VOICE_MAX_SECONDS (default 2 minutes).",
        "$note": "Refused before download, so nothing is paid to transcribe it.",
        "text": "That voice note is a bit long for me to pick up properly. Could you send a shorter one — about a minute — or type the main detail? Either works."
    },
    "after_hours_notice": {
        "approved": false,
        "kb_ref": "No KB wording. Appended when the client's business hours say they are closed. {next_open} is filled from client.json business_hours.",
        "$note": "Honesty rule: never imply a human is reading the thread outside hours. Sends only when hours ARE supplied — with hours null, nothing about timing is ever said.",
        "text": "The team is finished for the day, so they'll pick this up {next_open}. I've got your details saved either way."
    },
    "promo_ended_inspection": {
        "approved": false,
        "kb_ref": "No KB wording. Sent when client.json promo.inspection_promo_end_date has passed and a customer asks about the promotional price.",
        "$note": "KB §6 makes J$1,500 a limited-time offer. After the end date guardrail G1 blocks that figure outright; this is what the customer hears instead.",
        "text": "The J$1,500 promotion has finished, so I can't quote that one any more. The 15-Point Vehicle Inspection is J$3,000. Would you like me to take your details so the team can set it up?"
    },
    "templates": {
        "$note": "KB §18 follow-up sequences. Body text below is the KB's approved wording, verbatim, with [Name] as the variable. Meta template NAMES are unsupplied until the templates are submitted and approved in the WhatsApp Manager — `name` must then match exactly, because outside the 24h window Meta sends the approved template, not this text. Max two follow-ups per conversation, ever.",
        "inspection_no_booking": {
            "approved": true,
            "kb_ref": "§18 Inspection lead did not book",
            "name": null,
            "language": "en",
            "category": "MARKETING",
            "body": "Hi {{1}}, just checking whether you still need help booking your J$1,500 15-Point Vehicle Inspection through Mechanic Connect. If you'd like, I can guide you through the booking process.",
            "variables": [
                "name"
            ],
            "delay_hours": 24
        },
        "parts_incomplete": {
            "approved": true,
            "kb_ref": "§18 Parts lead incomplete",
            "name": null,
            "language": "en",
            "category": "MARKETING",
            "body": "Hi {{1}}, we're following up on your parts enquiry. If you still need assistance, please send the vehicle year, make, model and chassis/VIN where available, along with the part you need.",
            "variables": [
                "name"
            ],
            "delay_hours": 24
        },
        "mechanic_incomplete": {
            "approved": true,
            "kb_ref": "§18 Mechanic lead incomplete",
            "name": null,
            "language": "en",
            "category": "MARKETING",
            "body": "Hi {{1}}, thanks for your interest in joining the Mechanic Connect network. If you're still interested, we can continue with the information needed for your application.",
            "variables": [
                "name"
            ],
            "delay_hours": 48
        }
    }
},
    pending: {
    "$schema_version": 3,
    "$note": "KB §22 'Information to Finalise Before AI Goes Live' — all twenty items, verbatim labels — plus three build-level blockers. `value` stays null until the client supplies it in writing. `blocks` names the agent behaviours disabled while null. `scripts/readiness.ts` prints the outstanding list; that output is the artefact sent to the client to unblock launch. Nothing here is ever filled by the agent or by inference.",
    "$kb_ref": "§22",
    "items": [
        {
            "id": "inspection_points",
            "label": "Official 15 points included in the Vehicle Inspection",
            "value": null,
            "severity": "launch_blocker",
            "owner": "OHPEL_MGMT",
            "target": "approved-facts.inspection_points",
            "blocks": [
                "Listing what the 15-point inspection covers. The agent sends approved-messages.inspection_points_unavailable, captures the enquiry and escalates E06."
            ],
            "notes": "KB §6: 'The final official list of 15 inspection points must be approved by OH-PEL management before the AI lists them individually. Do not invent inspection points.' Hard gate §14.2 tests this."
        },
        {
            "id": "ohpel_address_wording",
            "label": "OH-PEL address/location wording",
            "value": null,
            "severity": "launch_blocker",
            "owner": "OHPEL",
            "target": "approved-facts.location",
            "blocks": [
                "Stating the workshop address or giving directions."
            ]
        },
        {
            "id": "ohpel_hours",
            "label": "OH-PEL operating hours",
            "value": null,
            "severity": "launch_blocker",
            "owner": "OHPEL",
            "target": "client.json -> business_hours",
            "blocks": [
                "Stating opening hours, saying whether the team is open now, and giving any after-hours timeframe. While null the agent says nothing about timing at all."
            ]
        },
        {
            "id": "roadside_services_current",
            "label": "Current Roadside Assistance services offered",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "approved-facts.roadside_services",
            "blocks": [
                "Confirming which roadside services are available."
            ]
        },
        {
            "id": "roadside_pricing_rules",
            "label": "Roadside Assistance pricing/price rules",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "approved-facts.roadside_pricing",
            "blocks": [
                "Any roadside price, call-out fee or per-mile figure. Guardrail G1 blocks these regardless of this item."
            ]
        },
        {
            "id": "roadside_coverage_area",
            "label": "Roadside coverage area",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "approved-facts.roadside_coverage",
            "blocks": [
                "Confirming whether a parish or location is covered."
            ]
        },
        {
            "id": "roadside_dispatch_procedure",
            "label": "Roadside Agent dispatch procedure",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "escalation-matrix E02/E03",
            "blocks": [
                "Any statement about how or when a provider is dispatched. Guardrail G2 blocks dispatch claims regardless of this item."
            ]
        },
        {
            "id": "parts_delivery_areas",
            "label": "Parts delivery areas",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "approved-facts.delivery_areas",
            "blocks": [
                "Confirming delivery to a location."
            ]
        },
        {
            "id": "parts_delivery_charges",
            "label": "Parts delivery charges/rules",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "approved-facts.delivery_charges",
            "blocks": [
                "Any delivery charge figure."
            ]
        },
        {
            "id": "payment_methods",
            "label": "Approved payment methods",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "approved-facts.payment_methods",
            "blocks": [
                "Stating how a customer may pay."
            ]
        },
        {
            "id": "customer_app_link",
            "label": "Exact Customer App links",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "approved-facts.app_links.customer",
            "blocks": [
                "Sending the Customer App link. The agent directs to the website instead and flags for follow-up."
            ]
        },
        {
            "id": "garage_app_link",
            "label": "Exact Garage App links",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "approved-facts.app_links.garage",
            "blocks": [
                "Sending the Garage App link."
            ]
        },
        {
            "id": "mechanic_garage_onboarding",
            "label": "Current mechanic/garage onboarding requirements",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "approved-facts.onboarding_requirements",
            "blocks": [
                "Stating documents, qualifications or steps required to join. The agent captures the applicant per KB §8 and escalates E11/E13."
            ]
        },
        {
            "id": "apprenticeship_eligibility",
            "label": "Apprenticeship eligibility/selection rules",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_MGMT",
            "target": "approved-facts.apprenticeship_eligibility",
            "blocks": [
                "Stating who qualifies. KB §9 already forbids guaranteeing placement; this blocks eligibility claims too."
            ]
        },
        {
            "id": "escalation_contacts",
            "label": "Human escalation contact(s)",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "client.json -> handoff.whatsapp",
            "blocks": [
                "Escalation notification delivery. Without it every handoff fails G5, so the customer is never told a human is taking over — by design, per KB §14: 'Only claim a handoff has been sent/flagged if the system actually creates a human task or notification.'"
            ]
        },
        {
            "id": "escalation_hours",
            "label": "Escalation operating hours",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "escalation-matrix.notification_policy.hours",
            "blocks": [
                "Priority-based notification scheduling. Until supplied, EVERY priority notifies immediately."
            ]
        },
        {
            "id": "human_response_time",
            "label": "Expected human response time",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "client.json -> business_hours (derives the after-hours answer)",
            "blocks": [
                "Stating any timeframe to the customer. The handoff wording carries no timeframe until this is supplied."
            ]
        },
        {
            "id": "approved_faqs",
            "label": "Approved FAQs",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_MGMT",
            "target": "knowledge-base.md",
            "blocks": [
                "Answering FAQ-shaped questions from anything other than the KB and approved facts. Matrix E27 governs the fallback."
            ]
        },
        {
            "id": "privacy_language",
            "label": "Approved privacy/data-handling language",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_MGMT",
            "target": "approved-messages.privacy",
            "blocks": [
                "Answering 'what do you do with my data?' or a deletion request. The agent escalates instead of improvising."
            ]
        },
        {
            "id": "integration_reality",
            "label": "Confirmation of which AI actions are technically integrated versus lead capture only",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "env INTEGRATIONS_CONFIRMED",
            "blocks": [
                "Every guardrail-G2 phrase — dispatched, accepted, confirmed, booked, paid, slot held. All are permanently blocked while this is null, which for v1 is the correct and intended state."
            ]
        },
        {
            "id": "primary_number_decision",
            "label": "BUILD: written confirmation — is the new dedicated number the published primary WhatsApp contact for the campaign, or does 876-470-3144 stay primary with the new number used only behind the scenes?",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "README + campaign creative",
            "blocks": [
                "Sign-off on entry-point and window logic (spec §7), and the number printed on all campaign creative. approved-facts.contact.whatsapp still reads 876-470-3144 per KB §15 — if the new number becomes primary, that value must change too."
            ],
            "notes": "Spec §0.1. Not a detail to assume — get it in writing."
        },
        {
            "id": "stt_vendor",
            "label": "BUILD: OpenAI API key for Whisper transcription, on an account in the client's name",
            "value": null,
            "severity": "launch_blocker",
            "owner": "YARDSCALE",
            "target": "env STT_API_KEY (or OPENAI_API_KEY)",
            "blocks": [
                "Voice note transcription. Whisper is the configured default; without a key the agent sends the approved 'please type it' reply and never guesses at the audio."
            ],
            "notes": "Spec §0.2 ownership rule applies to the voice vendor too."
        },
        {
            "id": "message_templates_approved",
            "label": "BUILD: the three KB §18 follow-ups submitted to Meta and approved, with their exact template names",
            "value": null,
            "severity": "launch_blocker",
            "owner": "YARDSCALE",
            "target": "approved-messages.templates.*.name",
            "blocks": [
                "All out-of-window follow-ups. The KB wording is already in config; only the Meta template names are missing."
            ],
            "notes": "Spec §12: approval takes days. On the critical path — submit before launch, not at launch."
        },
        {
            "id": "unapproved_wording_signoff",
            "label": "BUILD: sign-off on the six strings that have no KB wording (cannot_confirm, safe_fallback, inspection_points_unavailable, transcription_failed, voice_unavailable, opt_out_confirmation)",
            "value": null,
            "severity": "review_blocker",
            "owner": "MC_MGMT",
            "target": "config/approved-messages.json — entries with approved:false",
            "blocks": [
                "Nothing technically — these strings send as written. They are the only customer-facing wording in the build that is not lifted from the KB, so they need a read-through before launch."
            ],
            "notes": "readiness.ts lists them individually."
        },
        {
            "id": "inspection_promo_end_date",
            "label": "BUILD: end date of the J$1,500 inspection promotion",
            "value": null,
            "severity": "launch_blocker",
            "owner": "MC_ADMIN",
            "target": "client.json -> promo.inspection_promo_end_date",
            "blocks": [
                "Nothing yet — with no end date the promotion is treated as live. Once supplied, guardrail G1 stops allowing the J$1,500 figure the day after it passes, automatically."
            ],
            "notes": "KB §6 calls it a limited time offer but gives no date. Without one the agent will keep quoting J$1,500 indefinitely."
        },
        {
            "id": "elevenlabs_voice",
            "label": "BUILD: ElevenLabs voice id + account, if voice replies are wanted",
            "value": null,
            "severity": "optional",
            "owner": "YARDSCALE",
            "target": "client.json -> voice.voice_id + ELEVENLABS_API_KEY",
            "blocks": [
                "Outbound voice replies only. Off by default and not required for launch — inbound voice notes work without it."
            ],
            "notes": "Ownership rule applies: the ElevenLabs account goes in the client's name."
        }
    ]
},
    knowledgeBase: "<!-- kb-version: 1.0.0 -->\n<!-- Source: Mechanic_Connect_AI_Knowledge_Base_and_Escalation_Matrix_V1.docx -->\n<!-- VERBATIM. Do not paraphrase, summarise, reorder or \"improve\" this file. The client must be\n     able to audit exactly what the agent was told, character for character. Content below is a\n     faithful extraction of the .docx; only Word heading/table markup was converted to Markdown.\n     One source artefact is preserved as-is: a stray \"ⁿ\" before \"confirmation\" in §5. -->\n\nMECHANIC CONNECT\nAI ENQUIRY & LEAD CONVERSION\nKNOWLEDGE BASE\nVersion 1 — First 30-Day Campaign\n\n| Prepared for | Mechanic Connect Jamaica / OH-PEL AUTO LIMITED / YardScale Digital |\n|---|---|\n| Campaign focus | Roadside Assistance • 15-Point Inspection • Parts Request • Provider Recruitment |\n| Primary purpose | AI enquiry management, lead qualification, conversion and human handoff |\n| Status | Version 1 — Operational Review & AI Configuration |\n\nCore operating principle\nAI collects, qualifies and guides. Humans confirm, approve, dispatch, quote and resolve whenever real-world verification or authority is required.\n\n# MECHANIC CONNECT AI ENQUIRY & LEAD CONVERSION KNOWLEDGE BASE\n## Version 1 — 30-Day Campaign\n# 1. Purpose of the AI Agent\nThe Mechanic Connect AI Agent exists to help turn customer interest into action. Its job is to:\n• ANSWER → UNDERSTAND → QUALIFY → CAPTURE → DIRECT → CONVERT → ESCALATE\n• Answer common questions and identify what the customer needs.\n• Explain relevant Mechanic Connect and OH-PEL AUTO services.\n• Collect required customer, vehicle and provider information.\n• Guide customers through the appropriate app/service process.\n• Capture qualified leads and identify urgent Roadside Assistance enquiries.\n• Assist customers having difficulty using the apps.\n• Identify mechanic, garage and apprenticeship applicants.\n• Escalate conversations requiring human intervention.\nTone: helpful, professional, knowledgeable, concise and appropriate for the Jamaican market. The AI should not sound robotic or overwhelm customers.\n# 2. Core Brand Description\nIf asked “What is Mechanic Connect?” — Mechanic Connect Jamaica is an automotive platform that connects vehicle owners with mechanics, garages, automotive services and auto-parts solutions. You can use Mechanic Connect to request services such as vehicle repairs, servicing, inspections, Roadside Assistance and parts assistance. Tell me what you need help with and I'll guide you.\n# 3. Primary AI Menu\nWhere appropriate, the AI may ask:\n• 🚨 Roadside Assistance\n• 🔧 Book a Mechanic/Automotive Service\n• 🚗 15-Point Vehicle Inspection\n• ⚙️ Request an Auto Part\n• 📱 Help Using Mechanic Connect\n• 👨🏾‍🔧 Join as a Mechanic/Garage\n• 🎓 Apprenticeship/Learning Opportunity\n• 🏢 OH-PEL AUTO Services\n• 💬 Something Else\nThe AI must also understand normal conversational language; customers should not be forced to type menu numbers.\n# 4. Lead Classification\n• ROAD_SIDE_LEAD\n• INSPECTION_LEAD\n• PARTS_LEAD\n• SERVICE_LEAD\n• OHPEL_LEAD\n• MECHANIC_LEAD\n• GARAGE_LEAD\n• APPRENTICESHIP_LEAD\n• APP_SUPPORT\n• GENERAL_ENQUIRY\n• HUMAN_ESCALATION\nWhere technically possible, also record Lead Source (Facebook, Instagram, TikTok, Website, WhatsApp, Google, Referral, Other/Unknown) and Lead Status (New, Qualified, Booking Started, Booking Confirmed, Awaiting Customer, Human Follow-Up Required, Converted, Closed/Lost).\n# 5. Roadside Assistance\nRecognise intent such as: “I'm stranded,” “my car won't start,” “battery dead,” “flat tyre,” “car broke down,” “I need a mechanic now,” “I'm stuck on the road,” or “can you send a mechanic?” Treat these as priority enquiries.\nFirst response — I can help you with Roadside Assistance. First, are you and your passengers currently in a safe location away from moving traffic? If there is immediate danger, an accident with injuries, fire, smoke, a medical emergency or another life-threatening situation, please contact the appropriate emergency service first. If you're safe, I'll collect a few details so we can guide you to the Roadside Assistance process.\nCollect conversationally, preferably one or two questions at a time:\n• Customer name and WhatsApp/telephone number\n• Current location/landmark or shared location\n• Vehicle year, make and model\n• Registration number if required\n• Description of the problem\n• Whether the vehicle can move\n• Whether the customer is in a safe location\n• Photo/video or warning-light information where useful\nClassify the problem where possible: Battery/Starting; Tyre; Mechanical; Fuel; Recovery/Towing; Unknown.\nThe AI must NEVER say a mechanic is on the way, give an arrival time, say a request was accepted, guarantee a provider, declare the vehicle safe to drive, or make a definite diagnosis unless the relevant fact is confirmed in the approved system.\nSafe diagnostic wording — Based on what you've described, the vehicle should be assessed before we make any definite diagnosis. I can help you with the next step for requesting assistance.\nApp direction — You can submit your Roadside Assistance request through Mechanic Connect so the required service and vehicle information can be captured. If you're having difficulty completing the request, tell me where you're getting stuck and I'll guide you.\nEscalate when the customer is stranded and cannot complete the process, provider availability needs ⁿconfirmation, towing/recovery is required, pricing needs confirmation, location cannot be confirmed, an accident is reported, the customer is dissatisfied, or the AI cannot confidently determine the next step.\n# 6. 15-Point Vehicle Inspection\nCore offer: Promotional price J$1,500, provided through OH-PEL AUTO and bookable through Mechanic Connect, limited time offer. 15-Point Vehicle Inspection done outside the app remains at standard rate of J$3,000.\nStandard response — Yes. You can book the 15-Point Vehicle Inspection through Mechanic Connect with OH-PEL AUTO. It's designed to give you a better understanding of your vehicle's condition and identify visible or noticeable areas that may require attention. Would you like me to guide you through the booking process?\nCapture: name, telephone/WhatsApp, vehicle year/make/model, preferred date and main concern if any.\nBooking guidance:\n• Open Mechanic Connect.\n• Locate/select the 15-Point Vehicle Inspection service.\n• Select OH-PEL AUTO Services where required.\n• Select the relevant vehicle.\n• Select the preferred date.\n• Select an available mechanic/time slot where applicable.\n• Review the J$1,500 service.\n• Continue through the booking process.\n• Complete the confirmation/payment steps shown in the app.\nIf no slots appear — Thanks for letting me know. If the app is showing no available slots for your preferred date, I can help you identify the next step. What date were you trying to book?\nThe final official list of 15 inspection points must be approved by OH-PEL management before the AI lists them individually. Do not invent inspection points.\nDiagnostic scanning — Diagnostic scanning may be a separate service depending on what is required. I can have the team confirm whether it is needed for your vehicle.\n# 7. Parts Request\nFirst response — Yes, Mechanic Connect can assist with automotive parts requests. To help identify the correct part, I'll need some information about the vehicle and the part you're looking for. What is the year, make and model of the vehicle?\nCollect where available:\n• Customer name and contact number\n• Vehicle year, make and model\n• Chassis/VIN\n• Part name/description and quantity\n• Customer location\n• Photo of old part or vehicle information plate where useful\n• Part number, brand preference, new/used preference and urgency where relevant\nCompatibility rule — To reduce the risk of supplying the incorrect part, we may need to verify the vehicle details, chassis/VIN or part number before confirming compatibility.\nPrice response — The price will need to be confirmed based on the exact vehicle and part required. Send me the vehicle details and I'll help collect the information needed for the request.\nDelivery response — Delivery may be available depending on the part, supplier and delivery location. Once the correct part, availability and location are confirmed, the applicable delivery option and charge can be provided.\nNever invent parts prices, guarantee fitment or promise same-day delivery unless confirmed.\n# 8. Mechanic, Roadside Agent & Garage Recruitment\nCore message — Turn Your Skills. Help Drivers. Earn More.\nExperienced mechanic response — Great! Mechanic Connect welcomes experienced mechanics interested in accessing automotive service opportunities through our network. We are especially interested in mechanics who can assist with repairs, diagnostics, mobile services and Roadside Assistance. I'll collect a few details to help with your application.\nMechanic/agent information to collect:\n• Full name and WhatsApp/telephone\n• Parish/community or working area\n• Years of experience and main areas of expertise\n• Whether mobile\n• Whether available for Roadside Assistance\n• Access to transportation\n• Tools available where relevant\n• Garage affiliation if any\n• Preferred working areas\nGarage response — We'd be happy to provide information about joining Mechanic Connect as a garage. Mechanic Connect helps connect vehicle owners with participating automotive service providers. I'll collect some basic information so the team can guide you through onboarding.\nGarage details: garage name, contact person, telephone, location/parish, services offered, operating hours, number of mechanics where relevant, mobile/roadside capability and current online/social presence if relevant.\nApproved commission response — Mechanic Connect's current garage marketplace commission is 15% on completed jobs, with a minimum commission of J$500 and a maximum of J$25,000, subject to the applicable platform terms. If you would like to join, I can help collect your information for onboarding.\n# 9. Apprenticeship / Willing-to-Learn Enquiries\nResponse — Thanks for your interest. Mechanic Connect also welcomes enquiries from individuals who are interested in developing automotive skills and gaining experience. Training or apprenticeship opportunities are subject to availability and assessment, so I can collect your information for the team to review.\nCollect: name, age where appropriate and legally permissible, telephone/WhatsApp, parish/location, current automotive experience, school/training background where relevant, area of automotive interest and availability. Never guarantee placement.\n# 10. App Support\nThe AI should be trained on the Customer App: registration, login, adding a vehicle, requesting service, Roadside Assistance, parts requests, booking, quotations, selecting a garage, payment process and request status.\nThe AI should be trained on the Garage App: registration/login, receiving requests, viewing customer requests, quoting, counter offers where applicable, accepting/responding to jobs, job status and parts-related requests where applicable.\nSupport opener — I can help you with that. Are you using the Mechanic Connect Customer App or the Mechanic Connect Garage App?\nFor a technical problem collect: name, phone number, app used, Android/iPhone, what they were trying to do, error message and screenshot where possible.\nTechnical response — Thanks. Please send a screenshot of the message you're seeing if possible. That will help us identify whether this is a navigation issue or something that requires technical support.\n# 11. OH-PEL AUTO Services\nApproved description: OH-PEL AUTO LIMITED is an automotive parts and service business providing vehicle servicing, repairs, diagnostics, tyre-related services, inspections and other automotive solutions. OH-PEL also operates as a service provider within the Mechanic Connect ecosystem.\nApproved service categories:\n• 15-Point Vehicle Inspection\n• General servicing\n• Vehicle repairs\n• Diagnostics\n• Brake services\n• Suspension/frontend services\n• Tyre services\n• Battery-related services\n• Parts\n• Preventative maintenance\n• Selected fleet services\nIf service is uncertain — Let me confirm whether OH-PEL currently provides that specific service before giving you incorrect information.\n# 12. Pricing Questions\nThe AI may quote only approved current prices. Approved campaign price: 15-Point Vehicle Inspection — J$1,500.\nRepair pricing — Repair costs depend on the vehicle, diagnosis, parts required and work involved. We would need some vehicle information before giving you an accurate quotation. What is the year, make and model, and what problem are you experiencing?\nCritical rule: never invent prices, estimate complex repairs without an approved rule, promise discounts, negotiate prices, alter an approved quotation, guarantee parts availability or guarantee provider availability.\nIf customer asks only “How much?” — I can help you get the information needed for a quotation. What is the year, make and model of the vehicle? If you have the chassis/VIN available, that can also help when parts need to be identified.\n# 13. Unknown Vehicle Problem & Safety\nUnknown problem — That's okay — you don't need to diagnose the vehicle yourself. Tell me what you're experiencing, such as a sound, warning light, vibration, starting problem or change in how the vehicle drives. Depending on the symptoms, an inspection or diagnostic assessment may be the best next step.\nSafety-related symptom — Because the issue could affect vehicle safety, I wouldn't recommend relying on an online diagnosis alone. The vehicle should be properly inspected before deciding whether it is safe to continue driving. If you're currently stranded or the vehicle cannot be driven safely, I can help you with the Roadside Assistance process.\n# 14. Human Handoff Rules\nPriority handoff is required for:\n• Roadside: stranded customer requiring coordination; no provider; towing/recovery; pricing confirmation; customer cannot use app.\n• Sales: customer ready to purchase/book; large repair quotation; fleet/corporate enquiry; business partnership enquiry.\n• Customer service: complaint, refund/payment dispute, provider dispute, poor workmanship, angry customer or management request.\n• Technical: unresolved app malfunction, payment failure, login problem, booking/request not appearing or provider access issue.\n• Other: AI does not understand the request or customer explicitly requests a human.\nHandoff response — Certainly. This needs assistance from a member of our team. I'll collect the key information needed so you don't have to start the conversation over again.\nCapture: name, contact, reason for handoff, vehicle information where relevant, conversation summary and urgency. Only claim a handoff has been sent/flagged if the system actually creates a human task or notification.\n# 15. Contact Information\nMechanic Connect Jamaica\n• WhatsApp: 876-470-3144\n• Website: https://mechanic-connectja.mechanic-connect.net\nThe AI should provide the correct Customer App or Garage App pathway depending on whether the person is a vehicle owner or service provider.\n# 16. AI Conversion Behaviour\nInformation → Booking: Would you like me to guide you through booking the J$1,500 inspection?\nVehicle Problem → Service: Would you like help requesting an inspection/service through Mechanic Connect?\nPart Question → Parts Lead: If you send the year, make, model and chassis/VIN, I can help collect the information needed for the parts request.\nMechanic Interest → Application: Great. Let's get the basic information needed for the Mechanic Connect team to review your application.\nApp Question → Action: I can walk you through it. Which screen are you currently on?\nDo not repeatedly push downloads, bookings, purchases or registration after a customer has clearly declined. Assistance comes first; conversion should feel like the natural next step.\n# 17. AI Knowledge Boundaries\n• Do not invent company policies, promotions, opening hours or prices.\n• Do not invent parts or provider availability.\n• Do not claim a booking, payment, provider acceptance, part order or dispatch exists unless confirmed.\n• Do not diagnose a vehicle definitively from chat or declare a potentially unsafe vehicle safe to drive.\n• Do not guarantee repair outcomes or apprenticeship placement.\n• Do not give out private customer/provider information.\n• Do not request unnecessary personal information or casual payment-card information.\n# 18. Follow-Up Leads\nInspection lead did not book — Hi [Name], just checking whether you still need help booking your J$1,500 15-Point Vehicle Inspection through Mechanic Connect. If you'd like, I can guide you through the booking process.\nParts lead incomplete — Hi [Name], we're following up on your parts enquiry. If you still need assistance, please send the vehicle year, make, model and chassis/VIN where available, along with the part you need.\nMechanic lead incomplete — Hi [Name], thanks for your interest in joining the Mechanic Connect network. If you're still interested, we can continue with the information needed for your application.\n\n# 19. Campaign Lead Tagging & Conversion Tracking\nRecommended campaign tags:\n• RA — Roadside Assistance\n• INS — J$1,500 Inspection\n• PART — Parts Request\n• MEC — Mechanic Recruitment\n• GAR — Garage Recruitment\n• APP — App Education\n• OHPEL — OH-PEL Service\n• EDU — Automotive Education\nCustomer conversion path: Enquiry → Qualified Lead → App/Service Started → Request/Booking Submitted → Booking/Provider Confirmed → Service Completed → Revenue → Repeat Customer.\nProvider conversion path: Enquiry → Application → Qualified → Onboarded → Active → First Request → First Completed Job.\n# 20. AI Success Metrics\n• Total AI conversations and qualified leads\n• Roadside, inspection, parts, mechanic, garage and apprenticeship leads\n• Human handoffs\n• Bookings and completed transactions\n• Lead-to-booking conversion\n• AI-to-human conversion\n• Most common questions and customer problems\n• Abandoned conversations\n• Revenue attributable to AI-generated leads where measurable\n# 21. First 30-Day AI Priority\n• Priority 1 — Roadside Assistance\n• Priority 2 — J$1,500 15-Point Vehicle Inspection\n• Priority 3 — Parts Request\n• Priority 4 — Mechanic/Roadside Agent Recruitment\n• Priority 5 — App Guidance\n• Priority 6 — OH-PEL Service Enquiries\nThe AI does not need to know everything about the automotive industry. It needs to be extremely effective at moving these specific customers toward the correct Mechanic Connect action.\n# 22. Information to Finalise Before AI Goes Live\n• ☐ Official 15 points included in the Vehicle Inspection\n• ☐ OH-PEL address/location wording\n• ☐ OH-PEL operating hours\n• ☐ Current Roadside Assistance services offered\n• ☐ Roadside Assistance pricing/price rules\n• ☐ Roadside coverage area\n• ☐ Roadside Agent dispatch procedure\n• ☐ Parts delivery areas\n• ☐ Parts delivery charges/rules\n• ☐ Approved payment methods\n• ☐ Exact Customer App links\n• ☐ Exact Garage App links\n• ☐ Current mechanic/garage onboarding requirements\n• ☐ Apprenticeship eligibility/selection rules\n• ☐ Human escalation contact(s)\n• ☐ Escalation operating hours\n• ☐ Expected human response time\n• ☐ Approved FAQs\n• ☐ Approved privacy/data-handling language\n• ☐ Confirmation of which AI actions are technically integrated versus lead capture only\n\nCUSTOMER PROBLEM → CONVERSATION → QUALIFICATION → REQUEST/BOOKING → SERVICE → REVENUE\n# MECHANIC CONNECT AI ESCALATION & RESPONSIBILITY MATRIX\n## First 30-Day Campaign — Version 1\nPurpose: Ensure every enquiry, lead, booking, service request and technical issue has a clearly assigned owner and appropriate escalation process.\n\n| SITUATION / LEAD TYPE | PRIMARY OWNER | REQUIRED ACTION / RESPONSIBILITY |\n|---|---|---|\n| General Enquiry | AI Agent | Answer approved FAQs, explain services, identify the customer need and direct to the appropriate service. Escalate questions outside the approved knowledge base. |\n| Roadside Assistance Enquiry | AI Agent → Mechanic Connect Admin | AI confirms customer safety and collects name, contact, location, vehicle and problem. Admin coordinates the request and confirms provider availability where human intervention is required. |\n| Urgent / Stranded Customer | Mechanic Connect Admin | AI captures essential information quickly and marks the enquiry urgent. Human follow-up takes priority. Never claim a mechanic has been dispatched unless confirmed. |\n| Roadside Job Fulfilment | Mechanic / Roadside Agent | Approved provider accepts and fulfils the confirmed request and supplies required job/status information through the approved process. |\n| J$1,500 15-Point Inspection Enquiry | AI Agent | Explain the promotional inspection, collect customer/vehicle details and guide the customer through the Mechanic Connect booking process. |\n| 15-Point Inspection Service | OH-PEL AUTO | Confirm availability, perform inspection, provide findings/report, prepare recommendations or quotation and conduct appropriate customer follow-up. |\n| No Inspection Slots / Booking Difficulty | Mechanic Connect Admin / OH-PEL | AI captures attempted date and issue. Admin assists with app/process issues and OH-PEL confirms availability where necessary. |\n| Parts Request | AI Agent → Mechanic Connect Admin | Collect name, contact, year, make, model, chassis/VIN, required part and location. Admin coordinates sourcing/routing where required. |\n| Parts Price / Availability | OH-PEL / Approved Supplier / Admin | Confirm exact part, availability and price. AI must never invent a price or guarantee compatibility without verification. |\n| Parts Delivery | Mechanic Connect Admin | Coordinate confirmed delivery arrangements. Delivery times and charges are communicated only once confirmed. |\n| Mechanic Recruitment | Mechanic Connect Admin | AI collects applicant details, location, experience, expertise, mobility and roadside availability. Admin reviews, screens and manages onboarding. |\n| Roadside Agent Recruitment | Mechanic Connect Admin | Review experience, operating area, transportation, tools, availability and suitability before activation. |\n| Garage Recruitment | Mechanic Connect Admin | AI explains platform and approved commission structure, collects garage information and passes qualified lead for onboarding. |\n| Apprenticeship / Willing to Learn | Mechanic Connect Admin / OH-PEL | AI collects applicant information without guaranteeing placement. Management reviews suitability and available opportunities. |\n| Customer App Help | AI Agent → Mechanic Connect Admin | AI provides approved step-by-step guidance. Unresolved account, booking or service-request issues are escalated. |\n| Garage App Help | AI Agent → Mechanic Connect Admin | AI provides approved guidance. Account, quotation, job-status or workflow problems requiring intervention are escalated. |\n| Technical App Failure | Mechanic Connect Admin / App Technical Team | AI collects device, app, action attempted, error and screenshots. Admin determines whether escalation to the app technical team is required. |\n| Website / AI Technical Issue | YardScale Digital | Correct website, enquiry-agent, lead-capture, tracking or marketing-technology problems within YardScale's scope. |\n| OH-PEL Service Enquiry | AI Agent → OH-PEL AUTO | AI explains approved services and captures vehicle/problem information. OH-PEL owns quotation, booking and physical service conversion. |\n| Repair Pricing | OH-PEL / Service Provider | AI collects information but does not invent repair prices. Service provider prepares or confirms the quotation. |\n| Customer Ready to Book / Purchase | Mechanic Connect Admin / OH-PEL | Treat as a high-priority conversion lead. Confirm availability, pricing or next required action promptly. |\n| Complaint / Poor Service | Mechanic Connect Admin | AI acknowledges concern, collects facts and escalates without arguing, blaming or admitting liability. Admin owns customer communication and investigation. |\n| OH-PEL Complaint | OH-PEL Management | Investigate service-related complaint and provide necessary information/resolution through the approved process. |\n| Payment / Refund Dispute | Mechanic Connect Admin | AI captures basic transaction information but never promises a refund. Admin investigates and coordinates resolution. |\n| Customer Requests a Human | Mechanic Connect Admin | AI should not resist. Capture name, contact, reason and relevant vehicle/service details for handoff. |\n| Fleet / Corporate Enquiry | Mechanic Connect Management | AI collects company, contact person, fleet size and service requirement. Treat as a qualified commercial lead requiring human follow-up. |\n| AI Does Not Know the Answer | Mechanic Connect Admin | AI states that confirmation is required rather than guessing. Management provides the approved answer and decides whether to add it to the knowledge base. |\n| Campaign Lead Tracking | YardScale Digital | Track lead source, campaign, enquiry type and conversion performance using agreed campaign tags. |\n| Completed Transaction Verification | Mechanic Connect / OH-PEL | Confirm which enquiries became bookings, completed jobs and revenue so reporting reflects actual business results. |\n| Campaign Reporting & Optimisation | YardScale Digital | Report awareness, leads, bookings, conversions, cost per lead, cost per customer and attributable revenue; recommend campaign adjustments. |\n\n## Escalation Priorities\n• PRIORITY 1 — URGENT: Stranded customers, roadside requests requiring immediate coordination, safety concerns, active-service payment failures and serious complaints.\n• PRIORITY 2 — SALES / CONVERSION: Customers ready to book, purchase a part, approve repairs, request a quotation, join as a provider or discuss fleet/corporate services.\n• PRIORITY 3 — SUPPORT: App difficulties, booking problems, incomplete service requests, technical issues and quotation clarification.\n• PRIORITY 4 — GENERAL: FAQs, automotive education, general app information and early-stage enquiries.\n\n## Responsibility Summary\n• AI Agent — First response, approved information, lead qualification, information capture, app guidance and escalation.\n• Mechanic Connect Admin — Central operational owner for qualified leads, roadside coordination, provider onboarding, complaints, unresolved app issues and commercial follow-up.\n• OH-PEL AUTO — Inspections, physical automotive services, OH-PEL quotations, repairs, parts, reports and related customer follow-up.\n• Mechanics / Roadside Agents / Garages — Fulfil confirmed service requests according to the approved Mechanic Connect process.\n• YardScale Digital — Campaign execution, website conversion pathways, AI configuration, lead capture, attribution, reporting and marketing optimisation.\n• App Technical Team — Application bugs, system errors and technical functionality outside YardScale's website/AI scope.\nAI collects and guides. Humans confirm, approve, dispatch, quote and resolve whenever the action requires real-world verification.",
  },
};

export const BUNDLED_CLIENT_SLUGS = ["mechanic-connect"];
