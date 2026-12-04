import { DataTier } from '@prisma/client'
import { EMISSION_FACTORS as F, TIER3_DEFAULTS as T3 } from '../config/emission-factors.config'
import { runCalculation } from './calculation-engine'
import { AuditContext, CategoryInputs } from './types'

const areaType = Object.keys(T3.electricityKwhPerStudentYear)[0] as AuditContext['areaType']
const ctx: AuditContext = { enrollment: 100, areaType }
const find = (inputs: CategoryInputs, category: string) =>
  runCalculation(inputs, ctx).resolutions.find((r) => r.category === category)!

describe('runCalculation', () => {
  it('treats a meter reading as MEASURED and applies the grid factor', () => {
    const line = find({ electricity: { measuredKwh: 1000 } }, 'ELECTRICITY')
    expect(line.tier).toBe(DataTier.MEASURED)
    expect(line.emissions).toBeCloseTo(1000 * F.gridElectricity.value, 2)
  })

  it('treats a bill-derived figure as ESTIMATED', () => {
    const line = find({ electricity: { measuredKwh: 1000, estimatedFromBill: true } }, 'ELECTRICITY')
    expect(line.tier).toBe(DataTier.ESTIMATED)
  })

  it('falls back to a DEFAULT value when nothing is given', () => {
    const line = find({}, 'ELECTRICITY')
    expect(line.tier).toBe(DataTier.DEFAULT)
    expect(line.activityValue).toBeCloseTo(T3.electricityKwhPerStudentYear[areaType] * 100, 2)
    expect(runCalculation({}, ctx).partiallyDefault).toBe(true)
  })

  it('never lets solar push electricity below zero', () => {
    const line = find({ electricity: { measuredKwh: 100, solarAnnualKwh: 500 } }, 'ELECTRICITY')
    expect(line.emissions).toBe(0)
  })

  it('adds the three scopes up to the total and per-student figure', () => {
    const r = runCalculation({ electricity: { measuredKwh: 1000 } }, ctx)
    expect(r.scope1Emissions + r.scope2Emissions + r.scope3Emissions).toBeCloseTo(r.totalEmissions, 1)
    expect(r.emissionsPerStudent).toBeCloseTo(r.totalEmissions / 100, 2)
    expect(r.tier1Pct + r.tier2Pct + r.tier3Pct).toBeCloseTo(100, 0)
  })

  it('gives no grade without enrolment', () => {
    const r = runCalculation({}, { ...ctx, enrollment: 0 })
    expect(r.emissionsPerStudent).toBeNull()
    expect(r.grade).toBeNull()
  })

  it('caps a mostly-default audit at C+ or worse', () => {
    expect(['C+', 'C', 'D']).toContain(runCalculation({}, ctx).grade)
  })

  it('lists recommendations biggest saving first', () => {
    const recs = runCalculation({ electricity: { measuredKwh: 5000 } }, ctx)
      .recommendations as { potentialReductionKg: number }[]
    const savings = recs.map((r) => r.potentialReductionKg)
    expect(savings).toEqual([...savings].sort((a, b) => b - a))
  })
})
