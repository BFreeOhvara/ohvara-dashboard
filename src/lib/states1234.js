// P1234 — who runs the life test in every state and DC, where to book it, fingerprints, and the wait after a fail.
// Every fact is from an official page (the state, its test company, or NIPR): src = that page, on = the day it was read.
// Not confirmed = null or left out, and the page says "ask your leader". Never fill a gap from memory or a prep school.
// fp.need: true / false / null. listed = "no" because the official lists don't have them. after = they wait for the test or the application.
// how = that page explains it, nobody books there. first = apply for the license before the test. apply = not on NIPR. report = one more thing they ask for.
export const STATES = {
  AK: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/ak/insurance.html', src: 'https://www.commerce.alaska.gov/web/ins/InsuranceProducer', on: '2026-12-23' },
    fp: { need: true, link: 'https://dps.alaska.gov/statewide/approved-fingerprinters/', how: true, when: 'Someone on the state’s list puts your prints on a card, and you mail it in with your license application.', after: 'test', src: 'https://nipr.com/licensing-center/state-requirements/alaska-resident-licensing-individual', on: '2026-12-23' },
    retake: { wait: null, src: 'https://www.pearsonvue.com/us/en/ak/insurance.html', on: '2026-12-23' },
  },
  AL: {
    test: { who: 'the University of Alabama', book: 'https://training.ua.edu/insurance-testing/', src: 'https://aldoi.gov/licensing/examsites.aspx', on: '2026-12-23' },
    fp: { need: true, who: 'Fieldprint', link: 'https://fieldprintalabama.com', when: 'After you pass, about a day before you apply for your license.', after: 'test', src: 'https://aldoi.gov/licensing/Fingerprinting.aspx', on: '2026-12-23' },
    retake: { wait: 'No wait after a first try. After a second, it’s 90 days.', src: 'https://training.ua.edu/insurance-testing/', on: '2026-12-23' },
  },
  AR: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/arins', src: 'https://insurance.arkansas.gov/industry-regulation/licensing/license-application-information/', on: '2026-12-23' },
    fp: { need: false, src: 'https://insurance.arkansas.gov/industry-regulation/licensing/license-application-information/', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that. After 3 tries, it’s 4 weeks.', src: 'https://test-takers.psiexams.com/api/content/bulletin/6386', on: '2026-12-23' },
    report: { text: 'Arkansas also asks for a background check.', src: 'https://insurance.arkansas.gov/industry-regulation/licensing/license-application-information/', on: '2026-12-23' },
  },
  AZ: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/anzins', src: 'https://test-takers.psiexams.com/api/content/bulletin/12139', on: '2026-12-23' },
    fp: { need: true, who: 'Fieldprint', link: 'https://difi.az.gov/sites/default/files/AZ%20Fingerprint%20Process%20Guide%2020240111.pdf', how: true, code: 'INS-055.A', when: 'After you apply for your license. Start on the state’s own site with this code. The page shows each step.', after: 'license', src: 'https://difi.az.gov/sites/default/files/AZ%20Fingerprint%20Process%20Guide%2020240111.pdf', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that. After 4 tries in a year, it’s a year’s wait.', src: 'https://test-takers.psiexams.com/api/content/bulletin/12139', on: '2026-12-23' },
  },
  CA: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/cadi', src: 'https://www.insurance.ca.gov/0200-industry/0020-apply-license/0100-indiv-resident/upload/PSI-Candidate-Information-Bulletin-English-10-28-2026.pdf', on: '2026-12-23' },
    fp: { need: true, who: 'Capital Live Scan', link: 'https://www.applicantservices.com/CADOI', when: 'After you apply for your license.', after: 'license', src: 'https://www.insurance.ca.gov/0200-industry/0200-prod-licensing/0100-applicant-info/0300-ca-fingerprint/', on: '2026-12-23' },
    retake: { wait: null, src: 'https://www.insurance.ca.gov/0200-industry/0020-apply-license/0100-indiv-resident/upload/PSI-Candidate-Information-Bulletin-English-10-28-2026.pdf', on: '2026-12-23' },
  },
  CO: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/co/insurance.html', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/120600.pdf', on: '2026-12-23' },
    fp: { need: null, src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/120600.pdf', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/120600.pdf', on: '2026-12-23' },
  },
  CT: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/ct/insurance.html', src: 'https://portal.ct.gov/cid/licensing/producer-individual', on: '2026-12-23' },
    fp: { need: false, src: 'https://portal.ct.gov/cid/licensing/producer-individual', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/120700.pdf', on: '2026-12-23' },
  },
  DC: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/dc/insurance.html', src: 'https://www.pearsonvue.com/us/en/dc/insurance.html', on: '2026-12-23' },
    fp: { need: true, who: 'Fieldprint', link: 'https://disb.dc.gov/publication/fingerprinting-requirements', how: true, when: 'After you pass and apply for your license. DC’s insurance office sets up the visit.', after: 'license', src: 'https://disb.dc.gov/publication/fingerprinting-requirements', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/120900.pdf', on: '2026-12-23' },
  },
  DE: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/de/insurance.html', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/120800.pdf', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://uenroll.identogo.com/', code: '27S46Z', when: 'After you pass. The report has to be under 90 days old when the state gets it.', after: 'test', src: 'https://insurance.delaware.gov/wp-content/uploads/sites/15/2025/06/Lic_Proc.pdf', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/120800.pdf', on: '2026-12-23' },
  },
  FL: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/fl/insurance.html', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121000.pdf', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://fl.state.identogo.com/?RESTART&DFSORI=DFS-1-FL921060Z', when: 'The same day as your test, if you can.', src: 'https://www.myfloridacfo.com/division/agents/licensing/agents-and-adjusters/fingerprinting-information', on: '2026-12-23' },
    retake: { wait: null, src: 'https://myfloridacfo.com/division/agents/licensing/faq', on: '2026-12-23' },
    apply: { who: 'MyFloridaCFO', link: 'https://www.myfloridacfo.com/division/agents/licensing', src: 'https://www.myfloridacfo.com/division/agents/licensing/agents-and-adjusters/fingerprinting-information', on: '2026-12-23' },
  },
  GA: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/ga/insurance.html', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121100.pdf', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://ga.state.identogo.com/ata', code: '2TGJ6B', when: 'After you apply for your license. The state approves it first, then you pick a day.', after: 'license', src: 'https://oci.georgia.gov/document/document/licensing-background-check-fingerprinting-procedure', on: '2026-12-23' },
    retake: { wait: 'Wait 14 days before you test again. After a third try, it’s 60 days.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121100.pdf', on: '2026-12-23' },
    apply: { who: 'Sircon', link: 'https://www.sircon.com/georgia', src: 'https://oci.georgia.gov/document/document/licensing-background-check-fingerprinting-procedure', on: '2026-12-23' },
  },
  HI: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/hi/insurance.html', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121200.pdf', on: '2026-12-23' },
    fp: { need: true, who: 'Fieldprint', link: 'https://fieldprinthawaii.com', code: 'HI-DCCA-INS', when: 'After you pass, before you apply for your license.', after: 'test', src: 'https://cca.hawaii.gov/ins/producers-instructions_insurance_license/', on: '2026-12-23' },
    retake: { wait: 'At a test center, wait 24 hours. Online, it’s 2 weeks.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121200.pdf', on: '2026-12-23' },
  },
  IA: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/ia/insurance.html', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121600.pdf', on: '2026-12-23' },
    fp: { need: true, who: 'Fieldprint', link: 'https://fieldprintiowa.com/individuals', when: 'After you apply for your license. Your NIPR confirmation has the code.', after: 'license', src: 'https://iid.iowa.gov/producer-fingerprinting-and-criminal-history-checks', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121600.pdf', on: '2026-12-23' },
  },
  ID: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/id/insurance.html', src: 'https://doi.idaho.gov/industry/licensing-services/testing-and-fingerprints/', on: '2026-12-23' },
    fp: { need: true, who: 'Pearson VUE', link: 'https://www.pearsonvue.com/us/en/id/insurance.html', code: 'InsID-FPELC', codeNote: 'Pick this in the exam list', when: 'You can book them with your test.', src: 'https://doi.idaho.gov/industry/licensing-services/testing-and-fingerprints/', on: '2026-12-23' },
    retake: { wait: 'Wait 24 hours before you test again.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121300.pdf', on: '2026-12-23' },
  },
  IL: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/il/insurance.html', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121400.pdf', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://nipr.com/licensing-center/state-requirements/illinois-resident-licensing-individual', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121400.pdf', on: '2026-12-23' },
  },
  IN: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/in/insurance.html', src: 'https://www.in.gov/idoi/licensing/resident-licensing/examination-procedure-checklist/', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://www.in.gov/idoi/licensing/resident-licensing/resident-licensing-guidelinesrequirements/', on: '2026-12-23' },
    retake: { wait: 'Wait 48 hours before you test again.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121500.pdf', on: '2026-12-23' },
  },
  KS: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/ks/insurance.html', src: 'https://www.insurance.kansas.gov/licensing/producer-examinations', on: '2026-12-23' },
    fp: { need: true, who: 'Pearson VUE', link: 'https://www.pearsonvue.com/us/en/ks/insurance.html', code: 'KSINSFP', codeNote: 'Then pick this one', when: 'Do them before you apply for your license. Choose OTHER in the exam list.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121700.pdf', on: '2026-12-23' },
    retake: { wait: 'Wait 7 days before you test again.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/121700.pdf', on: '2026-12-23' },
  },
  KY: {
    test: { who: 'the Kentucky Department of Insurance', book: 'https://insurance.ky.gov/doieservices/UserRole.aspx', note: 'Kentucky opens booking once it has gone through your application.', src: 'https://insurance.ky.gov/ppc/newstatic_Info.aspx?static_ID=71', on: '2026-12-23' },
    fp: { need: false, src: 'https://insurance.ky.gov/ppc/Documents/CHECKLIST%20apply%20for%20a%20license.pdf', on: '2026-12-23' },
    retake: { wait: 'You can book again the next business day.', src: 'https://insurance.ky.gov/ppc/newstatic_Info.aspx?static_ID=71', on: '2026-12-23' },
    first: { src: 'https://insurance.ky.gov/ppc/newstatic_Info.aspx?static_ID=71', on: '2026-12-23' },
    report: { text: 'Kentucky also asks for a background report from kycourts.gov.', src: 'https://insurance.ky.gov/ppc/Documents/CHECKLIST%20apply%20for%20a%20license.pdf', on: '2026-12-23' },
  },
  LA: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/ladi', src: 'https://test-takers.psiexams.com/api/content/bulletin/4088', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://ldi.la.gov/industry/producer-adjuster/license-application/fingerprinting-requirements', how: true, when: 'Wait until you’ve applied. Louisiana emails you how to book.', after: 'license', src: 'https://ldi.la.gov/industry/producer-adjuster/license-application/fingerprinting-requirements', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/4088', on: '2026-12-23' },
  },
  MA: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/ma/insurance.html', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/122300.pdf', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://malegislature.gov/Laws/GeneralLaws/PartI/TitleXXII/Chapter175/Section162L', on: '2026-12-23' },
    retake: { wait: null, src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/122300.pdf', on: '2026-12-23' },
  },
  MD: {
    test: { who: 'Prometric', book: 'https://www.prometric.com/exams/mia/', src: 'https://insurance.maryland.gov/Producer/Pages/Producer-Initial-and-Renewal-Licenses.aspx', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://insurance.maryland.gov/Producer/Pages/Producer-Initial-and-Renewal-Licenses.aspx', on: '2026-12-23' },
    retake: { wait: 'Wait 4 days before you test again.', src: 'https://www.prometric.com/files/mia/Maryland-Insurance-LIB.pdf', on: '2026-12-23' },
  },
  ME: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/me/insurance.html', src: 'https://www.maine.gov/pfr/insurance/frequently-asked-questions/producers', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://nipr.com/licensing-center/state-requirements/maine-resident-licensing-individual', on: '2026-12-23' },
    retake: { wait: 'You can book again after 1 day.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/122000.pdf', on: '2026-12-23' },
  },
  MI: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/midifs', src: 'https://www.michigan.gov/difs/industry/licensing-ins/examinations', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://www.michigan.gov/difs/industry/licensing-ins/agnt-ins/general-info/how-to-become-licensed-as-a-resident-producer', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/2736', on: '2026-12-23' },
    first: { src: 'https://www.michigan.gov/difs/industry/licensing-ins/agnt-ins/general-info/how-to-become-licensed-as-a-resident-producer', on: '2026-12-23' },
  },
  MN: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/mnins', src: 'https://test-takers.psiexams.com/api/content/bulletin/11090', on: '2026-12-23' },
    fp: { need: true, who: 'PSI', link: 'https://test-takers.psiexams.com/mnins', when: 'On the day of your test, at the same place.', src: 'https://test-takers.psiexams.com/api/content/bulletin/11090', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/11090', on: '2026-12-23' },
    apply: { who: 'Sircon', link: 'https://www.sircon.com/minnesota', src: 'https://test-takers.psiexams.com/api/content/bulletin/11090', on: '2026-12-23' },
  },
  MO: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/mo/insurance.html', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/122600.pdf', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://nipr.com/licensing-center/state-requirements/missouri-resident-licensing-individual', on: '2026-12-23' },
    retake: { wait: 'You can book again after 1 day.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/122600.pdf', on: '2026-12-23' },
  },
  MS: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/ms/insurance.html', src: 'https://www.mid.ms.gov/mississippi-insurance-department/licensing/licensing-examinations/', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/122500.pdf', on: '2026-12-23' },
    retake: { wait: 'You can book again after 1 day.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/122500.pdf', on: '2026-12-23' },
  },
  MT: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/mt/insurance.html', src: 'https://csimt.gov/steps-to-obtaining-a-resident-insurance-license/', on: '2026-12-23' },
    fp: { need: true, link: 'https://csimt.gov/wp-content/uploads/2026/05/Fingerprints-for-Insurance-Licensing-Purposes_2026.pdf', how: true, code: 'MT920050Z', codeNote: 'The ORI to put on your card', when: 'After you pass and apply. The police or a fingerprint shop puts them on a card, and you mail it in.', after: 'license', src: 'https://csimt.gov/wp-content/uploads/2026/05/Fingerprints-for-Insurance-Licensing-Purposes_2026.pdf', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/122700.pdf', on: '2026-12-23' },
  },
  NC: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/nc/insurance.html', note: 'Pearson VUE emails you when you can book, 1 to 2 days after you apply.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/123400.pdf', on: '2026-12-23' },
    fp: { need: true, who: 'A local police or sheriff’s office', link: 'https://www.ncdoi.gov/documents/agent-services/licensing-checklist-new-resident/download', how: true, when: 'After you apply for your license. The form comes by email in 1 to 2 days.', after: 'license', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/123400.pdf', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/123400.pdf', on: '2026-12-23' },
    first: { src: 'https://www.ncdoi.gov/documents/agent-services/licensing-checklist-new-resident/download', on: '2026-12-23' },
  },
  ND: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/ndins', src: 'https://test-takers.psiexams.com/api/content/bulletin/8286', on: '2026-12-23' },
    fp: { need: true, who: 'PSI', link: 'https://www.insurance.nd.gov/producers/resident-producer/apply-resident-producer-license', how: true, when: 'On the day of your test in Bismarck or Fargo. The page lists what to bring.', src: 'https://www.insurance.nd.gov/producers/resident-producer/apply-resident-producer-license', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/8286', on: '2026-12-23' },
  },
  NE: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/neins', src: 'https://doi.nebraska.gov/sites/default/files/doc/CandidateInfoBulletin.pdf', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://doi.nebraska.gov/sites/default/files/doc/First%20Time%20Licensee%20Checklist%20No%20Remote%20Testing.pdf', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day.', src: 'https://doi.nebraska.gov/sites/default/files/doc/First%20Time%20Licensee%20Checklist%20No%20Remote%20Testing.pdf', on: '2026-12-23' },
  },
  NH: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/nhins', src: 'https://test-takers.psiexams.com/api/content/bulletin/12113', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://nipr.com/licensing-center/state-requirements/new-hampshire-resident-licensing-individual', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/12113', on: '2026-12-23' },
  },
  NJ: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/njins', src: 'https://test-takers.psiexams.com/api/content/bulletin/1640', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://uenroll.identogo.com/', code: '2F16Y3', when: 'Right after you pass, before you apply for your license.', after: 'test', src: 'https://www.nj.gov/dobi/insliced/livescan.htm', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/1640', on: '2026-12-23' },
  },
  NM: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/nmins', src: 'https://www.osi.state.nm.us/en/individuals-and-agencies/', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://nm.state.identogo.com/', code: '2BH27J', when: 'After you pass, before you apply for your license.', after: 'test', src: 'https://www.osi.state.nm.us/wp-content/uploads/2026/10/INDIVDUAL-LICENSING-INSTRUCTIONS.pdf', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that. After a fourth try, it’s 6 months.', src: 'https://test-takers.psiexams.com/api/content/bulletin/12151', on: '2026-12-23' },
  },
  NV: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/nv/insurance.html', src: 'https://doi.nv.gov/Licensing/License_Types/Producer/Individuals/', on: '2026-12-23' },
    fp: { need: true, who: 'A shop on Nevada’s list', link: 'https://doi.nv.gov/Licensing/Fingerprints_and_Background_Reports/', how: true, when: 'Only after you apply for your license. Bring the form from your confirmation email.', after: 'license', src: 'https://doi.nv.gov/Licensing/Fingerprints_and_Background_Reports/', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/122900.pdf', on: '2026-12-23' },
  },
  NY: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/nyins', src: 'https://www.dfs.ny.gov/apps_and_licensing/agents_and_brokers/home', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://nipr.com/licensing-center/state-requirements/new-york-resident-licensing-individual', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/7228', on: '2026-12-23' },
  },
  OH: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/ohins', src: 'https://test-takers.psiexams.com/api/content/bulletin/5493', on: '2026-12-23' },
    fp: { need: true, who: 'PSI', link: 'https://test-takers.psiexams.com/ohins', when: 'On the day of your test, at the same place.', src: 'https://test-takers.psiexams.com/api/content/bulletin/5493', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/5493', on: '2026-12-23' },
  },
  OK: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/okins', src: 'https://test-takers.psiexams.com/api/content/bulletin/10769', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://nipr.com/licensing-center/state-requirements/oklahoma-resident-licensing-individual', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/10769', on: '2026-12-23' },
  },
  OR: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/orins', src: 'https://test-takers.psiexams.com/api/content/bulletin/7301', on: '2026-12-23' },
    fp: { need: true, who: 'Fieldprint', link: 'https://www.fieldprintoregon.com/', code: 'FPORDeptConsumerBusServDAS', when: 'Before you apply for your license. PSI test centers in Oregon take walk-ins too.', src: 'https://dfr.oregon.gov/business/licensing/insurance/Pages/fingerprint.aspx', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/7301', on: '2026-12-23' },
  },
  PA: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/pain', src: 'https://test-takers.psiexams.com/api/content/bulletin/7282', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://uenroll.identogo.com', code: '1KGBGJ', when: 'After you pass and apply for your license. Prints done before that get thrown out.', after: 'license', src: 'https://test-takers.psiexams.com/api/content/bulletin/7282', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/7282', on: '2026-12-23' },
  },
  RI: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/ri/insurance.html', src: 'https://www.DBR.ri.gov/sites/g/files/xkgbur696/files/2022-02/ins_producer-licensing-instructions.pdf', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://nipr.com/licensing-center/state-requirements/rhode-island-resident-licensing-individual', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/124000.pdf', on: '2026-12-23' },
    report: { text: 'Rhode Island also asks for a BCI background report from the Attorney General.', src: 'https://nipr.com/licensing-center/state-requirements/rhode-island-resident-licensing-individual', on: '2026-12-23' },
  },
  SC: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/sc/insurance.html', src: 'https://www.pearsonvue.com/us/en/sc/insurance.html', on: '2026-12-23' },
    fp: { need: true, link: 'https://doi.sc.gov/879/Fingerprinting', how: true, when: 'Only after you apply for your license. South Carolina emails you how to book.', after: 'license', src: 'https://doi.sc.gov/879/Fingerprinting', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/125000.pdf', on: '2026-12-23' },
  },
  SD: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/sd/insurance.html', src: 'https://dlr.sd.gov/insurance/producers/resident_producers.aspx', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://nipr.com/licensing-center/state-requirements/south-dakota-resident-licensing-individual', on: '2026-12-23' },
    retake: { wait: 'Wait 24 hours before you test again.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/124200.pdf', on: '2026-12-23' },
  },
  TN: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/tn/insurance.html', src: 'https://www.tn.gov/commerce/insurance/agent-producer-resources/licensing-packets-instructions-forms/producer-with-exams.html', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://www.identogo.com', code: 'TN920680Z', when: 'After you pass, at least 2 business days before you apply for your license.', after: 'test', src: 'https://www.tn.gov/commerce/insurance/agent-producer-resources/fingerprint.html', on: '2026-12-23' },
    retake: { wait: 'Wait 10 days before you test again. After a second try, it’s 30 days.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/124300.pdf', on: '2026-12-23' },
  },
  TX: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/tx/insurance.html', src: 'https://www.tdi.texas.gov/agent/general-life-apply.html', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://www.tdi.texas.gov/agent/fingerprinting-process.html', when: 'After you pass, before you apply for your license. Start on the state’s page and it emails you the code.', after: 'test', src: 'https://www.tdi.texas.gov/agent/fingerprint-instructions.html', on: '2026-12-23' },
    retake: { wait: 'You can book again within a day.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/124400.pdf', on: '2026-12-23' },
  },
  UT: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/utins', note: 'PSI takes over on January 4, 2027, and is booking now.', src: 'https://insurance.utah.gov/licensees/producers/exam', on: '2026-12-23' },
    fp: { need: true, after: 'test', src: 'https://insurance.utah.gov/licensees/producers/exam', on: '2026-12-23' },
    retake: { wait: null, src: 'https://prometric.com/files/ut-insurance/Utah-LIB.pdf', on: '2026-12-23' },
  },
  VA: {
    test: { who: 'Prometric', book: 'https://www.prometric.com/virginia/insurance', src: 'https://www.scc.virginia.gov/regulated-industries/bureau-of-insurance/licensed-agent/applying-for-a-individual-va-insurance-license/', on: '2026-12-23' },
    fp: { need: true, who: 'Fieldprint', link: 'https://fieldprintvirginia.com/individuals', code: 'FPVABOIProducer', when: 'They can’t be more than 90 days old when you apply for your license.', src: 'https://www.scc.virginia.gov/regulated-industries/bureau-of-insurance/licensed-agent/applying-for-a-individual-va-insurance-license/', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours. After a third try, it’s 30 days.', src: 'https://www.scc.virginia.gov/media/sccvirginiagov-home/regulated-industries/insurance/licensing--registration/apply-for-an-individual-virginia-insurance-license/insva-cib-final.pdf', on: '2026-12-23' },
  },
  VT: {
    test: { who: 'Prometric', book: 'https://www.prometric.com/vermont/insurance', src: 'https://nipr.com/licensing-center/state-information/vermont', on: '2026-12-23' },
    fp: { need: false, listed: true, src: 'https://www.prometric.com/files/vermont/Vermont-Licensing-Bulletin.pdf', on: '2026-12-23' },
    retake: { wait: 'Wait at least 24 hours before you test again.', src: 'https://prometric.com/media/2082/download', on: '2026-12-23' },
  },
  WA: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/waoic', src: 'https://test-takers.psiexams.com/api/content/bulletin/6616', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://www.identogo.com/locations/washington', when: 'After you apply for your license. You’ll need the number from your application.', after: 'license', src: 'https://www.insurance.wa.gov/producers-adjusters/licensing/get-licensed/fingerprint-requirements', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/6616', on: '2026-12-23' },
  },
  WI: {
    test: { who: 'PSI', book: 'https://test-takers.psiexams.com/wiins', src: 'https://oci.wi.gov/Pages/Agents/ExamRequirements.aspx', on: '2026-12-23' },
    fp: { need: true, who: 'Fieldprint', link: 'https://www.fieldprintwisconsin.com/', code: 'FPWIOCIInsurance', when: 'Any time before you apply for your license.', src: 'https://oci.wi.gov/Pages/Agents/FingerPrinting.aspx', on: '2026-12-23' },
    retake: { wait: 'You can book again the next day, and test as early as the day after that.', src: 'https://test-takers.psiexams.com/api/content/bulletin/7174', on: '2026-12-23' },
  },
  WV: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/wv/insurance.html', src: 'https://www.wvinsurance.gov/Divisions_Licensing', on: '2026-12-23' },
    fp: { need: true, who: 'IdentoGO', link: 'https://www.identogo.com', code: '228NS5', when: 'After you pass.', after: 'test', src: 'https://www.wvinsurance.gov/Divisions_Licensing', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/124900.pdf', on: '2026-12-23' },
  },
  WY: {
    test: { who: 'Pearson VUE', book: 'https://www.pearsonvue.com/us/en/wy/insurance.html', src: 'https://doi.wyo.gov/licensing/producers', on: '2026-12-23' },
    fp: { need: true, link: 'https://doi.wyo.gov/licensing/producers', how: true, when: 'After you apply for your license. Wyoming mails you a packet, and you send your prints back.', after: 'license', src: 'https://doi.wyo.gov/licensing/producers', on: '2026-12-23' },
    retake: { wait: 'You can book again after 24 hours.', src: 'https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/125100.pdf', on: '2026-12-23' },
  },
}
