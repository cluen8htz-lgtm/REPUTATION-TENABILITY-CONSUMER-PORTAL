# System Description Template (Section III of the SOC 2 report)

Replace every {{placeholder}}. Auditors test the system as described here — keep it
accurate and boundary it tightly (only what is in scope for the report).

## 1. Company overview
- Legal entity: {{company legal name}}
- Services in scope: {{what the system does for customers}}
- Infrastructure: {{cloud provider / colo / on-prem}}
- Software: {{apps, languages, key frameworks}}
- People: {{headcount, departments touching the system}}
- Procedures: {{SDLC, change mgmt, incident mgmt}}
- Data: {{categories of data processed, where stored, retention}}

## 2. Trust Services Criteria categories in scope
- [x] Security (Common Criteria — mandatory)
- [ ] Availability
- [ ] Processing Integrity
- [ ] Confidentiality
- [ ] Privacy

## 3. Complementary user-entity controls (dependent on customers)
- Customers must maintain access controls on their own accounts.
- {{list others as applicable}}

## 4. Exclusions and boundaries
- {{explicitly out-of-scope systems and why}}
