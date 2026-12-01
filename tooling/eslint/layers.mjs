// Clean Architecture boundaries:
// - domain/ imports only domain/, @gac/core and @gac/contracts;
// - app/ never imports infra/ or frameworks;
// - a module never reaches into another module's domain/ or app/ (talk through events or exported ports).
const FRAMEWORKS = [/^@nestjs\//, /^kysely/, /^pg$/, /^axios/, /^@prisma\//, /^prisma/, /^fastify/, /^jose/];

const HTTP_EXCEPTIONS = new Set([
  'HttpException',
  'BadRequestException',
  'UnauthorizedException',
  'ForbiddenException',
  'NotFoundException',
  'ConflictException',
  'TooManyRequestsException',
  'ServiceUnavailableException',
]);

function layerOf(path) {
  if (/\/domain\//.test(path)) return 'domain';
  if (/\/app\//.test(path)) return 'app';
  if (/\/infra\//.test(path)) return 'infra';
  return null;
}

function moduleOf(path) {
  return /\/modules\/([^/]+)\//.exec(path)?.[1] ?? null;
}

const noForbiddenImports = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const file = context.filename;
    const layer = layerOf(file);
    const fileModule = moduleOf(file);

    return {
      ImportDeclaration(node) {
        const source = node.source.value;
        const isFramework = FRAMEWORKS.some((r) => r.test(source));
        const isRelative = source.startsWith('.');
        const target = isRelative ? new URL(source, `file://${file}`).pathname : source;

        if (layer === 'domain' && (isFramework || layerOf(target) === 'app' || layerOf(target) === 'infra' || target.includes('/shared/infra/'))) {
          context.report({ node, message: 'domain/ may only import domain/, @gac/core and @gac/contracts' });
        }
        if (layer === 'domain' && source === '@gac/core') {
          for (const specifier of node.specifiers) {
            const name = specifier.imported?.name;
            if (name && HTTP_EXCEPTIONS.has(name)) {
              context.report({ node: specifier, message: `domain/ must not use ${name}: throw a DomainException (e.g. InvalidValueException)` });
            }
          }
        }
        if (layer === 'app' && (isFramework || layerOf(target) === 'infra' || target.includes('/shared/infra/'))) {
          context.report({ node, message: 'app/ must not import infra/ or frameworks' });
        }

        const targetModule = isRelative ? moduleOf(target) : null;
        const targetLayer = layerOf(target);
        if (fileModule && targetModule && fileModule !== targetModule && (targetLayer === 'domain' || targetLayer === 'app')) {
          context.report({ node, message: `module "${fileModule}" must not import the ${targetLayer}/ of module "${targetModule}"` });
        }
      },
    };
  },
};

export const layersPlugin = { rules: { 'no-forbidden-imports': noForbiddenImports } };
