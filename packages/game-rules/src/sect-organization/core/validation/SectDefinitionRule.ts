import type { SectModule } from '../plugin/index.js';
import type { ValidationRule } from './ValidationPipeline.js';

/** 只校验可序列化定义，不接触运行时实现。 */
export class SectDefinitionRule implements ValidationRule<SectModule> {
  validate(module: SectModule): void {
    const definition = module.definition;
    if (!definition.id.trim()) throw new Error('宗门ID不能为空');
    if (
      !Number.isInteger(definition.configVersion) ||
      definition.configVersion < 1
    ) {
      throw new Error(`宗门 ${definition.id} 配置版本必须为正整数`);
    }
    if (
      !definition.raceIds.length ||
      new Set(definition.raceIds).size !== definition.raceIds.length
    ) {
      throw new Error(`宗门 ${definition.id} 的准入种族必须存在且唯一`);
    }
    if (
      !Number.isInteger(definition.onboarding.initialContribution) ||
      definition.onboarding.initialContribution < 0
    ) {
      throw new Error(`宗门 ${definition.id} 入宗贡献无效`);
    }
  }
}
