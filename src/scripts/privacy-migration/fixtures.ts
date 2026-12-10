export interface SyntheticUserFixture {
  docId: string;
  data: Record<string, unknown>;
  existingPrivateProfile?: Record<string, unknown>;
}

export function buildSyntheticHistoricalFixtures(): SyntheticUserFixture[] {
  const ts = '2025-01-15T10:00:00.000Z';
  return [
    // 1. Valid historical CO with legacy private fields
    {
      docId: 'syn-co-01',
      data: {
        id: 'syn-co-01',
        displayName: 'Col. Vikramaditya Sen',
        role: 'co',
        battalionId: 'demo-bat-01',
        designation: 'Commanding Officer',
        phone: '9000000001',
        address: '101 Fictional Cantt Road',
        email: 'co.demo@example.invalid',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 2. Valid historical Adam Officer
    {
      docId: 'syn-adj-02',
      data: {
        id: 'syn-adj-02',
        displayName: 'Maj. Ananya Bose',
        role: 'adjutant_officer',
        battalionId: 'demo-bat-01',
        designation: 'Adam Officer',
        phone: '9000000002',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 3. Valid historical SM
    {
      docId: 'syn-sm-03',
      data: {
        id: 'syn-sm-03',
        displayName: 'Sub. Maj. Harpreet Gill',
        role: 'sm',
        battalionId: 'demo-bat-01',
        phone: '9000000003',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 4. Valid historical Staff
    {
      docId: 'syn-staff-04',
      data: {
        id: 'syn-staff-04',
        displayName: 'Hav. Ramesh Nair',
        role: 'staff',
        battalionId: 'demo-bat-01',
        phone: '9000000004',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 5. Valid historical ANO/CTO with institution scope
    {
      docId: 'syn-ano-05',
      data: {
        id: 'syn-ano-05',
        displayName: 'Lt. Kavita Rao',
        role: 'ano_cto',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        phone: '9000000005',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 6. Valid historical Cadet with institution scope
    {
      docId: 'syn-cadet-06',
      data: {
        id: 'syn-cadet-06',
        displayName: 'Cdt. Aarav Kulkarni',
        role: 'cadet',
        regimentalNumber: 'DEMO/25/SD/000006',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        year: 2,
        dept: 'CSE',
        rank: 'CDT',
        phone: '9000000006',
        address: '12 Synthetic Hostel',
        guardianName: 'Suresh Kulkarni',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 7. Valid historical Guardian with verified scope (no operational access)
    {
      docId: 'syn-guard-07',
      data: {
        id: 'syn-guard-07',
        displayName: 'Meera Kulkarni',
        role: 'guardian',
        battalionId: 'demo-bat-01',
        phone: '9000000007',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 8. Legacy admin role (quarantine)
    {
      docId: 'syn-admin-08',
      data: {
        id: 'syn-admin-08',
        displayName: 'Legacy Admin User',
        role: 'admin',
        battalionId: 'demo-bat-01',
        phone: '9000000008',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 9. Legacy manager role (quarantine)
    {
      docId: 'syn-mgr-09',
      data: {
        id: 'syn-mgr-09',
        displayName: 'Legacy Manager User',
        role: 'manager',
        battalionId: 'demo-bat-01',
        phone: '9000000009',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 10. Invalid role (quarantine)
    {
      docId: 'syn-invrole-10',
      data: {
        id: 'syn-invrole-10',
        displayName: 'Unknown Role User',
        role: 'superadmin',
        battalionId: 'demo-bat-01',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 11. Missing battalionId (quarantine)
    {
      docId: 'syn-nobat-11',
      data: {
        id: 'syn-nobat-11',
        displayName: 'No Battalion Staff',
        role: 'staff',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 12. Empty battalionId (quarantine)
    {
      docId: 'syn-emptybat-12',
      data: {
        id: 'syn-emptybat-12',
        displayName: 'Empty Battalion Staff',
        role: 'staff',
        battalionId: '   ',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 13. Missing institutionId for Cadet (quarantine)
    {
      docId: 'syn-noinst-cadet-13',
      data: {
        id: 'syn-noinst-cadet-13',
        displayName: 'Unscoped Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        regimentalNumber: 'DEMO/25/SD/000013',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 14. Missing institutionId for ANO/CTO (quarantine)
    {
      docId: 'syn-noinst-ano-14',
      data: {
        id: 'syn-noinst-ano-14',
        displayName: 'Unscoped ANO',
        role: 'ano_cto',
        battalionId: 'demo-bat-01',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 15. Conflicting battalionId with existing private profile (quarantine)
    {
      docId: 'syn-conflict-bat-15',
      data: {
        id: 'syn-conflict-bat-15',
        displayName: 'Conflict Battalion Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        phone: '9000000015',
        createdAt: ts,
        updatedAt: ts,
      },
      existingPrivateProfile: {
        id: 'syn-conflict-bat-15',
        battalionId: 'demo-bat-99',
        phone: '9000000015',
        updatedAt: ts,
      },
    },
    // 16. Conflicting institutionId (quarantine via scope conflict marker)
    {
      docId: 'syn-conflict-inst-16',
      data: {
        id: 'syn-conflict-inst-16',
        displayName: 'Conflict Institution Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        expectedInstitutionId: 'demo-inst-99',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 17. Document ID and internal id mismatch (quarantine)
    {
      docId: 'syn-mismatch-17',
      data: {
        id: 'syn-other-id-999',
        displayName: 'Mismatched ID User',
        role: 'staff',
        battalionId: 'demo-bat-01',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 18. Malformed phone number (quarantine)
    {
      docId: 'syn-badphone-18',
      data: {
        id: 'syn-badphone-18',
        displayName: 'Bad Phone Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        phone: 'not-a-phone',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 19. Malformed address value (quarantine)
    {
      docId: 'syn-badaddr-19',
      data: {
        id: 'syn-badaddr-19',
        displayName: 'Bad Address Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        address: 12345,
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 20. Existing private profile with identical data (eligible, unchanged)
    {
      docId: 'syn-identical-20',
      data: {
        id: 'syn-identical-20',
        displayName: 'Identical Profile Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        phone: '9000000020',
        address: '20 Synthetic Lane',
        guardianName: 'Parent Twenty',
        createdAt: ts,
        updatedAt: ts,
      },
      existingPrivateProfile: {
        id: 'syn-identical-20',
        battalionId: 'demo-bat-01',
        phone: '9000000020',
        address: '20 Synthetic Lane',
        guardianName: 'Parent Twenty',
        updatedAt: ts,
      },
    },
    // 21. Existing private profile with conflicting phone (quarantine)
    {
      docId: 'syn-conflict-phone-21',
      data: {
        id: 'syn-conflict-phone-21',
        displayName: 'Conflict Phone Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        phone: '9000000021',
        createdAt: ts,
        updatedAt: ts,
      },
      existingPrivateProfile: {
        id: 'syn-conflict-phone-21',
        battalionId: 'demo-bat-01',
        phone: '9999999999',
        updatedAt: ts,
      },
    },
    // 22. Missing private profile (eligible, will create)
    {
      docId: 'syn-missing-pp-22',
      data: {
        id: 'syn-missing-pp-22',
        displayName: 'Missing Private Profile Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        phone: '9000000022',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 23. Historical plaintext Aadhaar field (eligible, Aadhaar excluded by policy)
    {
      docId: 'syn-aadhaar-23',
      data: {
        id: 'syn-aadhaar-23',
        displayName: 'Aadhaar Legacy Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        phone: '9000000023',
        aadharNumber: '000011112222',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 24. Multiple private fields missing (eligible, creates minimal private profile)
    {
      docId: 'syn-nopii-24',
      data: {
        id: 'syn-nopii-24',
        displayName: 'Minimal Cadet',
        role: 'cadet',
        battalionId: 'demo-bat-01',
        institutionId: 'demo-inst-01',
        createdAt: ts,
        updatedAt: ts,
      },
    },
    // 25. Unknown legacy field with no approved destination (eligible, unknown field excluded & reported)
    {
      docId: 'syn-unknown-25',
      data: {
        id: 'syn-unknown-25',
        displayName: 'Legacy Extra Field Staff',
        role: 'staff',
        battalionId: 'demo-bat-01',
        legacyCampBadge: 'OLD-BADGE-99',
        createdAt: ts,
        updatedAt: ts,
      },
    },
  ];
}
