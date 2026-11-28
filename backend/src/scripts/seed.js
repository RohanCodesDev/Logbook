import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import pool from '../db/index.js';
import { insertSectionWithFields, PRESET_SHEET_DEFINITIONS } from '../utils/spendCalculator.js';

// Helper to calculate YYYY-MM-DD date relative to today
function getDateStr(daysAgo = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().split('T')[0];
}

const sampleContractSvg = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100" viewBox="0 0 800 1100" style="background:#fdfcf7;font-family:sans-serif;">
  <rect width="800" height="1100" fill="#fdfcf7"/>
  <rect x="40" y="40" width="720" height="1020" fill="none" stroke="#d4d4d8" stroke-width="2"/>
  <rect x="60" y="60" width="680" height="8" fill="#d97706"/>
  <text x="400" y="120" font-size="24" font-weight="bold" text-anchor="middle" fill="#18181b">OFFICIAL CONTRACT AGREEMENT</text>
  <text x="400" y="150" font-size="14" text-anchor="middle" fill="#71717a">Reference No: NHAI-KOL-2024/EPC-884</text>
  <line x1="80" y1="180" x2="720" y2="180" stroke="#e4e4e7" stroke-width="1"/>
  <text x="80" y="220" font-size="14" font-weight="bold" fill="#27272a">PARTIES:</text>
  <text x="80" y="245" font-size="13" fill="#52525b">Client: National Highways Authority of India (NHAI)</text>
  <text x="80" y="270" font-size="13" fill="#52525b">Principal Contractor: Apex Infrastructure Projects Ltd.</text>
  <text x="80" y="310" font-size="14" font-weight="bold" fill="#27272a">SCOPE OF WORK:</text>
  <text x="80" y="335" font-size="13" fill="#52525b">Execution of NH-12 Elevated Corridor expansion, pier foundations, and deck casting.</text>
  <text x="80" y="375" font-size="14" font-weight="bold" fill="#27272a">CONTRACT VALUE:</text>
  <text x="80" y="400" font-size="16" font-weight="bold" fill="#d97706">INR 3,50,00,000/- (Three Crores Fifty Lakhs Only)</text>
  <rect x="80" y="440" width="640" height="120" fill="#f4f4f5" rx="6"/>
  <text x="100" y="475" font-size="13" font-weight="bold" fill="#18181b">Key Execution Milestones:</text>
  <text x="100" y="500" font-size="12" fill="#52525b">• Milestone 1: Pier Foundation Pile Caps (30% Payment)</text>
  <text x="100" y="525" font-size="12" fill="#52525b">• Milestone 2: Pre-stressed Girder Launching (40% Payment)</text>
  <text x="100" y="550" font-size="12" fill="#52525b">• Milestone 3: Bituminous Wearing Course &amp; Final Handover (30% Payment)</text>
  <text x="80" y="800" font-size="13" fill="#71717a">Authorized Signatory: _________________________</text>
  <text x="480" y="800" font-size="13" fill="#71717a">Contractor Stamp: _________________________</text>
</svg>
`);

const sampleSiteMemoSvg = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100" viewBox="0 0 800 1100" style="background:#fdfcf7;font-family:sans-serif;">
  <rect width="800" height="1100" fill="#fdfcf7"/>
  <rect x="40" y="40" width="720" height="1020" fill="none" stroke="#d4d4d8" stroke-width="2"/>
  <rect x="60" y="60" width="680" height="8" fill="#0284c7"/>
  <text x="400" y="120" font-size="24" font-weight="bold" text-anchor="middle" fill="#18181b">SITE COMMENCEMENT MEMORANDUM</text>
  <text x="400" y="150" font-size="14" text-anchor="middle" fill="#71717a">Project: Sunrise Heights Commercial Tower</text>
  <line x1="80" y1="180" x2="720" y2="180" stroke="#e4e4e7" stroke-width="1"/>
  <text x="80" y="220" font-size="14" font-weight="bold" fill="#27272a">CLIENT APPROVAL &amp; WORK ORDER:</text>
  <text x="80" y="245" font-size="13" fill="#52525b">Client: Sunrise Realty &amp; Infratech Pvt Ltd</text>
  <text x="80" y="270" font-size="13" fill="#52525b">Budget Sanction: INR 1,85,00,000/-</text>
  <text x="80" y="310" font-size="14" font-weight="bold" fill="#27272a">SITE DETAILS:</text>
  <text x="80" y="335" font-size="13" fill="#52525b">Location: Plot II-C/8, Action Area II, New Town, Kolkata</text>
  <text x="80" y="360" font-size="13" fill="#52525b">Permitted Fleet: Sany SY215C, JCB 3DX, Ashok Leyland Dumpers</text>
  <text x="80" y="750" font-size="13" fill="#71717a">Chief Engineer: _________________________</text>
  <text x="480" y="750" font-size="13" fill="#71717a">Date: 15-Oct-2024</text>
</svg>
`);

export async function seedDatabase() {
  const client = await pool.connect();
  try {
    console.log('[Seed] Starting database seed...');
    await client.query('BEGIN');

    // 1. Truncate existing data to start clean
    console.log('[Seed] Truncating existing tables...');
    await client.query(`
      TRUNCATE TABLE agreement_attachments, agreements, crew_members, section_records, section_fields, project_sections, projects RESTART IDENTITY CASCADE
    `);

    // 2. Insert Projects
    console.log('[Seed] Seeding projects...');
    const projectInserts = [
      {
        name: 'Kolkata Highway Flyover Expansion',
        location: 'NH-12, Barasat-Airport Corridor, Kolkata',
        client: 'National Highways Authority of India (NHAI)',
        status: 'active',
        startDate: getDateStr(45),
        description: 'Construction of 4-lane elevated expressway, pillar pile foundations, fly ash sub-base, and pre-stressed girder placement.',
      },
      {
        name: 'Sunrise Heights Commercial Tower',
        location: 'Action Area II, New Town, Kolkata',
        client: 'Sunrise Realty & Infratech Pvt Ltd',
        status: 'active',
        startDate: getDateStr(30),
        description: 'G+18 luxury IT and commercial office building with double basement car parking and RCC shear wall core structure.',
      },
      {
        name: 'Eco Park Luxury Eco-Villas',
        location: 'Major Arterial Road, New Town Eco-Tourism Zone',
        client: 'Green Horizon Developers',
        status: 'planning',
        startDate: getDateStr(-10), // Starts in 10 days
        description: 'Gated community development with 24 duplex eco-villas, landscaping, perimeter security fencing, and solar microgrid.',
      },
    ];

    const projectMap = new Map();
    for (const p of projectInserts) {
      const { rows } = await client.query(
        `INSERT INTO projects (name, location, client, status, start_date, description)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [p.name, p.location, p.client, p.status, p.startDate, p.description]
      );
      projectMap.set(p.name, rows[0]);
    }
    const p1 = projectMap.get('Kolkata Highway Flyover Expansion');
    const p2 = projectMap.get('Sunrise Heights Commercial Tower');
    const p3 = projectMap.get('Eco Park Luxury Eco-Villas');

    // 3. Insert Sections & Custom Fields for Projects
    console.log('[Seed] Seeding project sections and custom fields...');

    // Project 1 Sections:
    const p1MachinesDef = {
      name: 'Machines',
      icon: 'truck',
      models: ['JCB 3DX Super', 'CAT 320D Excavator', 'L&T 9020 Wheel Loader', 'Komatsu PC210'],
      fields: PRESET_SHEET_DEFINITIONS.machines.fields,
    };
    const p1HyvasDef = {
      name: 'Hyvas',
      icon: 'truck',
      models: ['Tata Prima 2828', 'Tata 2518 Dumper', 'BharatBenz 2828C'],
      fields: PRESET_SHEET_DEFINITIONS.hyvas.fields,
    };
    const p1MaterialsDef = {
      name: 'Materials',
      icon: 'box',
      models: [],
      fields: PRESET_SHEET_DEFINITIONS.materials.fields,
    };
    const p1LabourDef = {
      name: 'Daily Labor',
      icon: 'users',
      models: [],
      fields: PRESET_SHEET_DEFINITIONS.labour.fields,
    };
    const p1ExpensesDef = {
      name: 'Expenses',
      icon: 'dollar',
      models: [],
      fields: PRESET_SHEET_DEFINITIONS.expenses.fields,
    };

    const s1_machines = await insertSectionWithFields(client, p1.id, p1MachinesDef);
    const s1_hyvas = await insertSectionWithFields(client, p1.id, p1HyvasDef);
    const s1_materials = await insertSectionWithFields(client, p1.id, p1MaterialsDef);
    const s1_labour = await insertSectionWithFields(client, p1.id, p1LabourDef);
    const s1_expenses = await insertSectionWithFields(client, p1.id, p1ExpensesDef);

    // Project 2 Sections:
    const p2MachinesDef = {
      name: 'Machines',
      icon: 'truck',
      models: ['Sany SY215C Excavator', 'JCB 3DX Super', 'Schwing Stetter Concrete Pump'],
      fields: PRESET_SHEET_DEFINITIONS.machines.fields,
    };
    const p2HyvasDef = {
      name: 'Hyvas',
      icon: 'truck',
      models: ['Tata 2518 Dumper', 'Ashok Leyland 2518 Dumper'],
      fields: PRESET_SHEET_DEFINITIONS.hyvas.fields,
    };
    const p2MaterialsDef = {
      name: 'Materials',
      icon: 'box',
      models: [],
      fields: PRESET_SHEET_DEFINITIONS.materials.fields,
    };
    const p2LabourDef = {
      name: 'Daily Labor',
      icon: 'users',
      models: [],
      fields: PRESET_SHEET_DEFINITIONS.labour.fields,
    };
    const p2ExpensesDef = {
      name: 'Expenses',
      icon: 'dollar',
      models: [],
      fields: PRESET_SHEET_DEFINITIONS.expenses.fields,
    };

    const s2_machines = await insertSectionWithFields(client, p2.id, p2MachinesDef);
    const s2_hyvas = await insertSectionWithFields(client, p2.id, p2HyvasDef);
    const s2_materials = await insertSectionWithFields(client, p2.id, p2MaterialsDef);
    const s2_labour = await insertSectionWithFields(client, p2.id, p2LabourDef);
    const s2_expenses = await insertSectionWithFields(client, p2.id, p2ExpensesDef);

    // Project 3 Sections:
    const p3MachinesDef = {
      name: 'Machines',
      icon: 'truck',
      models: ['Bobcat S450 Skid Steer', 'JCB 3DX Super'],
      fields: PRESET_SHEET_DEFINITIONS.machines.fields,
    };
    const p3ExpensesDef = {
      name: 'Site Setup Expenses',
      icon: 'dollar',
      models: [],
      fields: PRESET_SHEET_DEFINITIONS.expenses.fields,
    };
    const s3_machines = await insertSectionWithFields(client, p3.id, p3MachinesDef);
    const s3_expenses = await insertSectionWithFields(client, p3.id, p3ExpensesDef);

    // Helper to insert records into a section using field mapping
    async function insertRecords(secObj, records) {
      const f = secObj.fields;
      for (const r of records) {
        const rowData = {};
        f.forEach((field, idx) => {
          if (r.values[idx] !== undefined) {
            rowData[String(field.id)] = r.values[idx];
          }
        });
        await client.query(
          `INSERT INTO section_records (section_id, entry_date, data)
           VALUES ($1, $2::date, $3::jsonb)`,
          [secObj.section.id, r.date, JSON.stringify(rowData)]
        );
      }
    }

    console.log('[Seed] Seeding section records across past 14 days...');

    // --- Records for Project 1: Machines (Fields: Machine, Hours, Rate, Total, Operator) ---
    await insertRecords(s1_machines, [
      { date: getDateStr(0), values: ['CAT 320D Excavator', 8.5, 1800, 15300, 'Rajesh Sardar'] },
      { date: getDateStr(0), values: ['JCB 3DX Super', 7.0, 1200, 8400, 'Subhash Ghosh'] },
      { date: getDateStr(1), values: ['Komatsu PC210', 9.0, 2200, 19800, 'Bikram Sen'] },
      { date: getDateStr(2), values: ['L&T 9020 Wheel Loader', 6.0, 1500, 9000, 'Amit Mondal'] },
      { date: getDateStr(3), values: ['CAT 320D Excavator', 8.0, 1800, 14400, 'Rajesh Sardar'] },
      { date: getDateStr(5), values: ['JCB 3DX Super', 8.5, 1200, 10200, 'Subhash Ghosh'] },
      { date: getDateStr(7), values: ['Komatsu PC210', 7.5, 2200, 16500, 'Bikram Sen'] },
      { date: getDateStr(9), values: ['L&T 9020 Wheel Loader', 5.5, 1500, 8250, 'Amit Mondal'] },
      { date: getDateStr(11), values: ['CAT 320D Excavator', 8.0, 1800, 14400, 'Rajesh Sardar'] },
      { date: getDateStr(13), values: ['JCB 3DX Super', 9.0, 1200, 10800, 'Subhash Ghosh'] },
    ]);

    // --- Records for Project 1: Hyvas (Fields: Hyva, Trips, Rate, Total, Driver) ---
    await insertRecords(s1_hyvas, [
      { date: getDateStr(0), values: ['Tata Prima 2828', 6, 2400, 14400, 'Manoj Roy'] },
      { date: getDateStr(0), values: ['BharatBenz 2828C', 5, 2600, 13000, 'Ranjit Das'] },
      { date: getDateStr(1), values: ['Tata 2518 Dumper', 7, 2100, 14700, 'Tarun Pal'] },
      { date: getDateStr(2), values: ['Tata Prima 2828', 8, 2400, 19200, 'Manoj Roy'] },
      { date: getDateStr(4), values: ['BharatBenz 2828C', 6, 2600, 15600, 'Ranjit Das'] },
      { date: getDateStr(6), values: ['Tata 2518 Dumper', 6, 2100, 12600, 'Tarun Pal'] },
      { date: getDateStr(8), values: ['Tata Prima 2828', 7, 2400, 16800, 'Manoj Roy'] },
      { date: getDateStr(10), values: ['BharatBenz 2828C', 5, 2600, 13000, 'Ranjit Das'] },
      { date: getDateStr(12), values: ['Tata 2518 Dumper', 8, 2100, 16800, 'Tarun Pal'] },
    ]);

    // --- Records for Project 1: Materials (Fields: Material, Qty, Unit, Rate, Total, Vendor) ---
    await insertRecords(s1_materials, [
      { date: getDateStr(0), values: ['TMT Steel Rebars 25mm', 15, 'Tons', 58000, 870000, 'Jindal Steel & Power Ltd'] },
      { date: getDateStr(2), values: ['Ultratech OPC 53 Cement', 350, 'Bags', 385, 134750, 'Shyam Traders Cement Hub'] },
      { date: getDateStr(4), values: ['Coarse Sand (River Bed)', 12, 'Brass', 4500, 54000, 'Damodar River Aggregates'] },
      { date: getDateStr(7), values: ['20mm Blue Metal Stone', 18, 'Brass', 5200, 93600, 'Ajay Quarry Works'] },
      { date: getDateStr(11), values: ['Pre-stressing HT Strands', 6, 'Tons', 72000, 432000, 'Tata Steel Wire Division'] },
    ]);

    // --- Records for Project 1: Daily Labor (Fields: Worker / Team, Days / Count, Wage Rate, Total, Work Done) ---
    await insertRecords(s1_labour, [
      { date: getDateStr(0), values: ['Pier Cap Shuttering Gang (12 Men)', 12, 850, 10200, 'Pillar P-14 Deck Staging'] },
      { date: getDateStr(1), values: ['Concreting Vibrator Gang (8 Men)', 8, 900, 7200, 'Span-6 Girder Pouring'] },
      { date: getDateStr(3), values: ['Site Safety & Traffic Marshals', 4, 700, 2800, 'NH-12 Road Diversion Control'] },
      { date: getDateStr(6), values: ['Pile Head Chipping Crew (6 Men)', 6, 800, 4800, 'Pillar P-15 Foundation Cleanup'] },
      { date: getDateStr(10), values: ['Steel Binding Riggers (10 Men)', 10, 850, 8500, 'Pier P-16 Rebar Cage Assembly'] },
    ]);

    // --- Records for Project 1: Expenses (Fields: Item, Category, Amount, Paid By, Notes) ---
    await insertRecords(s1_expenses, [
      { date: getDateStr(0), values: ['Diesel Fuel (IOCL Bulk Tanker 1200L)', 'Fuel', 108000, 'Site Manager', 'Voucher #142 for machinery fleet'] },
      { date: getDateStr(3), values: ['Hydraulic Boom Hose Replacement', 'Transport', 18500, 'Mechanical Supervisor', 'CAT 320D emergency repair'] },
      { date: getDateStr(5), values: ['Concrete Core Compression Test (NABL)', 'Other', 9500, 'QC Engineer', 'P-13 Girder Lab Certification'] },
      { date: getDateStr(8), values: ['Site Generator Mobilization & Crane', 'Transport', 24000, 'Procurement', 'Flyover Night Shift Lighting'] },
    ]);

    // --- Records for Project 2: Machines ---
    await insertRecords(s2_machines, [
      { date: getDateStr(0), values: ['Schwing Stetter Concrete Pump', 6.0, 2500, 15000, 'Deepak Halder'] },
      { date: getDateStr(1), values: ['Sany SY215C Excavator', 8.0, 1950, 15600, 'Suraj Kumar'] },
      { date: getDateStr(3), values: ['JCB 3DX Super', 6.5, 1200, 7800, 'Ramesh Bauri'] },
      { date: getDateStr(6), values: ['Sany SY215C Excavator', 9.0, 1950, 17550, 'Suraj Kumar'] },
      { date: getDateStr(10), values: ['Schwing Stetter Concrete Pump', 7.0, 2500, 17500, 'Deepak Halder'] },
    ]);

    // --- Records for Project 2: Hyvas ---
    await insertRecords(s2_hyvas, [
      { date: getDateStr(0), values: ['Ashok Leyland 2518 Dumper', 7, 2200, 15400, 'Bimal Mondal'] },
      { date: getDateStr(1), values: ['Tata 2518 Dumper', 8, 2100, 16800, 'Santosh Shaw'] },
      { date: getDateStr(4), values: ['Ashok Leyland 2518 Dumper', 6, 2200, 13200, 'Bimal Mondal'] },
      { date: getDateStr(8), values: ['Tata 2518 Dumper', 7, 2100, 14700, 'Santosh Shaw'] },
    ]);

    // --- Records for Project 2: Materials ---
    await insertRecords(s2_materials, [
      { date: getDateStr(0), values: ['Ready-Mix Concrete M35 Grade', 45, 'Tons', 4800, 216000, 'RDC Concrete India Ltd'] },
      { date: getDateStr(2), values: ['Binding Wire 18 Gauge', 80, 'Kg', 85, 6800, 'Metro Hardware Mart'] },
      { date: getDateStr(5), values: ['Waterproof Shuttering Ply 12mm', 150, 'Pcs', 1450, 217500, 'Greenply Building Solutions'] },
      { date: getDateStr(9), values: ['Admixture Plastocrete RT Plus', 200, 'Liters', 160, 32000, 'Sika India Pvt Ltd'] },
    ]);

    // --- Records for Project 2: Daily Labor ---
    await insertRecords(s2_labour, [
      { date: getDateStr(0), values: ['Bar Bending Gang (10 Men)', 10, 900, 9000, 'Basement-2 Raft Foundation'] },
      { date: getDateStr(2), values: ['Shuttering Carpentry Team (8 Men)', 8, 950, 7600, 'Retaining Wall Formwork'] },
      { date: getDateStr(6), values: ['Basement Dewatering Helpers (4 Men)', 4, 750, 3000, 'Sump Pit Pump Operation'] },
    ]);

    // --- Records for Project 2: Expenses ---
    await insertRecords(s2_expenses, [
      { date: getDateStr(0), values: ['Dewatering Submersible Pump Rent', 'Other', 14200, 'Site Supervisor', 'Monsoon sump clearance'] },
      { date: getDateStr(2), values: ['Generator Diesel (400L)', 'Fuel', 36000, 'Petty Cash', 'Basement tower crane supply'] },
      { date: getDateStr(7), values: ['Municipal Dumping Ground Permits', 'Other', 12500, 'Project Admin', 'New Town Excavated Earth Disposal'] },
    ]);

    // --- Records for Project 3: Planning Site Prep ---
    await insertRecords(s3_machines, [
      { date: getDateStr(1), values: ['Bobcat S450 Skid Steer', 5.0, 1400, 7000, 'Ramesh Bauri'] },
    ]);
    await insertRecords(s3_expenses, [
      { date: getDateStr(2), values: ['Topographical Contour Survey & Total Station', 'Other', 25000, 'Consulting Surveyor', '24 Eco-villa layout marking'] },
      { date: getDateStr(4), values: ['Perimeter Barbed Wire Demarcation', 'Materials', 18500, 'Site In-Charge', 'Plot boundary protection'] },
    ]);

    // 4. Seed Workforce (crew_members)
    console.log('[Seed] Seeding workforce directory...');
    const crewMembers = [
      {
        name: 'Rajesh Sardar',
        role: 'operator',
        phone: '+91 98310 98211',
        vehicleMachine: 'CAT 320D Excavator',
        projectId: p1.id,
        wageRate: 1200,
        wageBasis: 'daily',
        licenseNo: 'WB-02-OP-8821',
        joiningDate: '2023-04-10',
        status: 'active',
        notes: 'Senior excavator pilot, specialized in pier trenching and heavy rock breaker attachments.',
      },
      {
        name: 'Subhash Ghosh',
        role: 'operator',
        phone: '+91 98305 44102',
        vehicleMachine: 'JCB 3DX Super',
        projectId: p1.id,
        wageRate: 950,
        wageBasis: 'daily',
        licenseNo: 'WB-14-OP-3319',
        joiningDate: '2023-08-15',
        status: 'active',
        notes: 'Backhoe loader operator with 7 years highway construction experience.',
      },
      {
        name: 'Manoj Roy',
        role: 'driver',
        phone: '+91 91234 56789',
        vehicleMachine: 'Tata Prima 2828',
        projectId: p1.id,
        wageRate: 850,
        wageBasis: 'daily',
        licenseNo: 'WB-22-DR-9014',
        joiningDate: '2023-06-01',
        status: 'active',
        notes: 'Heavy commercial multi-axle tipper driver, Barasat flyover route.',
      },
      {
        name: 'Ranjit Das',
        role: 'driver',
        phone: '+91 98741 23055',
        vehicleMachine: 'BharatBenz 2828C',
        projectId: p1.id,
        wageRate: 900,
        wageBasis: 'daily',
        licenseNo: 'WB-25-DR-5120',
        joiningDate: '2023-09-12',
        status: 'active',
        notes: 'Tipper dumper driver for stone aggregate & fly ash transport.',
      },
      {
        name: 'Bikram Sen',
        role: 'operator',
        phone: '+91 98300 12789',
        vehicleMachine: 'Komatsu PC210',
        projectId: p1.id,
        wageRate: 1300,
        wageBasis: 'daily',
        licenseNo: 'WB-01-OP-9901',
        joiningDate: '2022-11-20',
        status: 'active',
        notes: 'Certified heavy hydraulic excavator specialist.',
      },
      {
        name: 'Tarun Pal',
        role: 'driver',
        phone: '+91 94331 44521',
        vehicleMachine: 'Tata 2518 Dumper',
        projectId: p1.id,
        wageRate: 800,
        wageBasis: 'daily',
        licenseNo: 'WB-19-DR-8845',
        joiningDate: '2023-10-05',
        status: 'active',
        notes: 'Earthwork dumper operator on NH-12 night haulage.',
      },
      {
        name: 'Suraj Kumar',
        role: 'operator',
        phone: '+91 97480 33819',
        vehicleMachine: 'Sany SY215C Excavator',
        projectId: p2.id,
        wageRate: 1150,
        wageBasis: 'daily',
        licenseNo: 'JH-05-OP-7712',
        joiningDate: '2024-01-15',
        status: 'active',
        notes: 'Basement deep-excavation and diaphragm wall specialist.',
      },
      {
        name: 'Deepak Halder',
        role: 'operator',
        phone: '+91 98360 88204',
        vehicleMachine: 'Schwing Stetter Concrete Pump',
        projectId: p2.id,
        wageRate: 1100,
        wageBasis: 'daily',
        licenseNo: 'WB-09-OP-4491',
        joiningDate: '2023-05-18',
        status: 'active',
        notes: 'Stationary & boom concrete pump operator.',
      },
      {
        name: 'Bimal Mondal',
        role: 'driver',
        phone: '+91 90510 66312',
        vehicleMachine: 'Ashok Leyland 2518 Dumper',
        projectId: p2.id,
        wageRate: 850,
        wageBasis: 'daily',
        licenseNo: 'WB-24-DR-6623',
        joiningDate: '2023-11-01',
        status: 'active',
        notes: 'New Town commercial tower material transport driver.',
      },
      {
        name: 'Santosh Shaw',
        role: 'driver',
        phone: '+91 98312 77401',
        vehicleMachine: 'Tata 2518 Dumper',
        projectId: p2.id,
        wageRate: 850,
        wageBasis: 'daily',
        licenseNo: 'WB-11-DR-1102',
        joiningDate: '2024-02-01',
        status: 'active',
        notes: 'Dedicated muck disposal and debris removal.',
      },
      {
        name: 'Ramesh Bauri',
        role: 'operator',
        phone: '+91 98302 99182',
        vehicleMachine: 'Bobcat S450 Skid Steer',
        projectId: p3.id,
        wageRate: 950,
        wageBasis: 'daily',
        licenseNo: 'WB-07-OP-6621',
        joiningDate: '2024-03-10',
        status: 'active',
        notes: 'Compact equipment specialist for site grading and landscape leveling.',
      },
    ];

    for (const cm of crewMembers) {
      await client.query(
        `INSERT INTO crew_members (name, role, phone, vehicle_machine, project_id, wage_rate, wage_basis, license_no, joining_date, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          cm.name,
          cm.role,
          cm.phone,
          cm.vehicleMachine,
          cm.projectId,
          cm.wageRate,
          cm.wageBasis,
          cm.licenseNo,
          cm.joiningDate,
          cm.status,
          cm.notes,
        ]
      );
    }

    // 5. Seed Agreements & Contracts
    console.log('[Seed] Seeding agreements...');
    const agreementsData = [
      {
        title: 'Kolkata Highway Flyover Expansion - Master EPC Contract',
        agreementType: 'client',
        partyName: 'National Highways Authority of India (NHAI)',
        partyPhone: '+91 98301 22450',
        projectId: p1.id,
        startDate: getDateStr(45),
        endDate: getDateStr(-320), // Valid for next 320 days
        contractValue: 35000000.0, // ₹3.50 Cr
        paymentTerms: 'Monthly RA Bills with 5% retention money released on stage completion',
        referenceNo: 'NHAI/WB/NH12/PKG-4/2024',
        status: 'active',
        notes: 'Principal EPC work order for 4-lane elevated corridor package 4.',
        clauses:
          '1. Penalty of 0.5% per week on delay beyond Milestone-2.\n2. Steel and cement subject to price escalation formula (RBI Wholesale Price Index).\n3. Third-party testing by IIT Kharagpur mandatory for all high-strength concrete pours.\n4. Defect liability period of 36 months from final commissioning.',
        hasAttachment: true,
        attachmentDoc: sampleContractSvg,
        attachmentName: 'nhai_executed_epc_contract.svg',
        attachmentCaption: 'Executed Master Agreement with NHAI Stamp & Signature',
      },
      {
        title: 'Sunrise Heights Commercial Tower - Civil Structural Work',
        agreementType: 'client',
        partyName: 'Sunrise Realty & Infratech Pvt Ltd',
        partyPhone: '+91 94330 11982',
        projectId: p2.id,
        startDate: getDateStr(30),
        endDate: getDateStr(-270),
        contractValue: 18500000.0, // ₹1.85 Cr
        paymentTerms: 'Bi-weekly running bills with 10-day payment turnaround',
        referenceNo: 'SRI/NEWTOWN/TOWER-A/2024-09',
        status: 'active',
        notes: 'Civil shell, double basement, and core RCC structural agreement.',
        clauses:
          '1. Contractor responsible for all site safety, PPE compliance, and labour insurance.\n2. RMC concrete supply certified grade M35 and above from approved batching plants only.\n3. Mobilization advance of 10% adjusted against first 5 RA bills.',
        hasAttachment: true,
        attachmentDoc: sampleSiteMemoSvg,
        attachmentName: 'site_commencement_memo_signed.svg',
        attachmentCaption: 'Client Work Order & Site Handover Memorandum',
      },
      {
        title: 'Heavy Earthmoving Fleet Rental & Maintenance Agreement',
        agreementType: 'vendor',
        partyName: 'Bengal Infra Earthmovers & Equipment Corp',
        partyPhone: '+91 98315 77200',
        projectId: p1.id,
        startDate: getDateStr(40),
        endDate: getDateStr(-120),
        contractValue: 4200000.0, // ₹42 Lakhs
        paymentTerms: 'Monthly hour-meter invoice against certified logbook entries',
        referenceNo: 'BIE-RENTAL-2024/082',
        status: 'active',
        notes: 'Long-term lease for 2x CAT 320D Excavators, 1x Komatsu PC210, and 2x L&T Wheel Loaders.',
        clauses:
          '1. Diesel fuel provided on-site by principal contractor.\n2. Scheduled 250-hr servicing and breakdown mechanic support within 4 hours.\n3. Minimum guaranteed billing of 180 engine hours per month per machine.',
        hasAttachment: false,
      },
      {
        title: 'Eco Park Luxury Eco-Villas - Foundation & Boundary Contract',
        agreementType: 'client',
        partyName: 'Green Horizon Developers',
        partyPhone: '+91 98311 55677',
        projectId: p3.id,
        startDate: getDateStr(-10),
        endDate: getDateStr(-180),
        contractValue: 8500000.0, // ₹85 Lakhs
        paymentTerms: '15% advance mobilization, stage milestone disbursements',
        referenceNo: 'GHD/ECOVILLA/PH-1/2024',
        status: 'draft',
        notes: 'Preliminary site grading, perimeter boundary wall, and initial piling work order.',
        clauses:
          '1. Environmental preservation guidelines of Eco-Tourism zone strictly adhered to.\n2. Tree cutting prohibited without State Forest Department clearance certificate.',
        hasAttachment: false,
      },
    ];

    for (const a of agreementsData) {
      const { rows: aRows } = await client.query(
        `INSERT INTO agreements (
           title, agreement_type, party_name, party_phone, project_id,
           start_date, end_date, contract_value, payment_terms, reference_no,
           status, notes, clauses
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          a.title,
          a.agreementType,
          a.partyName,
          a.partyPhone,
          a.projectId,
          a.startDate,
          a.endDate,
          a.contractValue,
          a.paymentTerms,
          a.referenceNo,
          a.status,
          a.notes,
          a.clauses,
        ]
      );
      const agreementId = aRows[0].id;

      if (a.hasAttachment && a.attachmentDoc) {
        console.log(`[Seed] Adding photo attachment for agreement ${agreementId} (${a.title})...`);
        await client.query(
          `INSERT INTO agreement_attachments (
             agreement_id, file_name, mime_type, caption, data_url, file_size, source, sort_order
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            agreementId,
            a.attachmentName,
            'image/svg+xml',
            a.attachmentCaption,
            a.attachmentDoc,
            a.attachmentDoc.length,
            'upload',
            0,
          ]
        );
      }
    }

    await client.query('COMMIT');
    console.log('[Seed] Database seeded successfully!');

    // Print summary verification counts
    const { rows: pCount } = await client.query('SELECT COUNT(*)::int AS count FROM projects');
    const { rows: secCount } = await client.query('SELECT COUNT(*)::int AS count FROM project_sections');
    const { rows: fCount } = await client.query('SELECT COUNT(*)::int AS count FROM section_fields');
    const { rows: rCount } = await client.query('SELECT COUNT(*)::int AS count FROM section_records');
    const { rows: cCount } = await client.query('SELECT COUNT(*)::int AS count FROM crew_members');
    const { rows: aCount } = await client.query('SELECT COUNT(*)::int AS count FROM agreements');
    const { rows: attCount } = await client.query('SELECT COUNT(*)::int AS count FROM agreement_attachments');

    console.log('\n--- SEED SUMMARY ---');
    console.log(`Projects:             ${pCount[0].count}`);
    console.log(`Project Sections:     ${secCount[0].count}`);
    console.log(`Section Fields:       ${fCount[0].count}`);
    console.log(`Section Records:      ${rCount[0].count}`);
    console.log(`Crew Members:         ${cCount[0].count}`);
    console.log(`Agreements:           ${aCount[0].count}`);
    console.log(`Agreement Attachments:${attCount[0].count}`);
    console.log('--------------------\n');

    return {
      projects: pCount[0].count,
      sections: secCount[0].count,
      fields: fCount[0].count,
      records: rCount[0].count,
      crew: cCount[0].count,
      agreements: aCount[0].count,
      attachments: attCount[0].count,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[Seed] Seed failed:', err);
    throw err;
  } finally {
    client.release();
  }
}

// Auto-run when invoked directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedDatabase()
    .then(() => {
      console.log('[Seed] Done. Exiting.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[Seed] Error:', err);
      process.exit(1);
    });
}
