import { REALM_ORDER, type RealmType } from '@daoyou/constants/realms';
import type { SectAdmissionContext, SectDefinition } from '../domain/index.js';
import { StandardSectOrganizationModule } from '../organization/index.js';
import type { SectOrganizationTheme } from '@daoyou/game-domain/sects';
import type { SectModule } from './contracts.js';
import { AllowedRaceAdmissionPolicy } from './policies.js';

export interface StandardSectModuleOptions {
  organizationTheme?: SectOrganizationTheme;
  admissionRejectedReason?: string;
  minimumRealm?: RealmType;
}

export class StandardSectModule implements SectModule {
  readonly organization: StandardSectOrganizationModule;
  private readonly admission: AllowedRaceAdmissionPolicy;

  constructor(
    readonly definition: SectDefinition,
    private readonly options: StandardSectModuleOptions = {},
  ) {
    this.organization = new StandardSectOrganizationModule(
      options.organizationTheme,
    );
    this.admission = new AllowedRaceAdmissionPolicy(
      definition.raceIds,
      options.admissionRejectedReason ?? `当前种族无法拜入${definition.name}`,
    );
  }

  checkAdmission(context: SectAdmissionContext) {
    const minimum = this.options.minimumRealm;
    if (minimum && REALM_ORDER[context.realm] < REALM_ORDER[minimum])
      return { allowed: false as const, reason: `须到${minimum}期方可拜入${this.definition.name}` };
    return this.admission.check(context);
  }
}
