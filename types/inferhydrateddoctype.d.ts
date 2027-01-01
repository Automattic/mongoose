import {
  ArrayIdOption,
  ArrayItemId,
  DocumentArrayWithoutId,
  InlineArrayItem,
  StripId,
  IsPathRequired,
  IsSchemaTypeFromBuiltinClass,
  RequiredPaths,
  OptionalPaths,
  PathEnumOrString
} from './inferschematype';
import { UUID } from 'mongodb';

declare module 'mongoose' {
  export type InferHydratedDocTypeFromSchema<TSchema extends Schema<any>> = ObtainSchemaGeneric<TSchema, 'THydratedDocumentType'>;

  /**
   * Given a schema definition, returns the hydrated document type from the schema definition.
   */
  export type InferHydratedDocType<
    DocDefinition,
    TSchemaOptions extends Record<any, any> = DefaultSchemaOptions
  > = Require_id<ApplySchemaOptions<{
    [
    K in keyof (RequiredPaths<DocDefinition, TSchemaOptions['typeKey']> &
    OptionalPaths<DocDefinition, TSchemaOptions['typeKey']>)
    ]: IsPathRequired<DocDefinition[K], TSchemaOptions['typeKey']> extends true
      ? ObtainHydratedDocumentPathType<DocDefinition[K], TSchemaOptions['typeKey']>
      : ObtainHydratedDocumentPathType<DocDefinition[K], TSchemaOptions['typeKey']> | null;
  }, TSchemaOptions>>;

  /**
   * @summary Obtains schema Path type.
   * @description Obtains Path type by separating path type from other options and calling {@link ResolveHydratedPathType}
   * @param {PathValueType} PathValueType Document definition path type.
   * @param {TypeKey} TypeKey A generic refers to document definition.
   */
  type ObtainHydratedDocumentPathType<
    PathValueType,
    TypeKey extends string = DefaultTypeKey
  > = ResolveHydratedPathType<
    TypeKey extends keyof PathValueType
      ? TypeKey extends keyof PathValueType[TypeKey]
        ? PathValueType
        : PathValueType[TypeKey]
      : PathValueType,
    TypeKey extends keyof PathValueType
      ? TypeKey extends keyof PathValueType[TypeKey]
        ? {}
        : Omit<PathValueType, TypeKey>
      : {},
    TypeKey,
    HydratedDocTypeHint<PathValueType>,
    HydratedDiscriminatorEnumType<PathValueType>
  >;

  /**
   * @summary Allows users to optionally choose their own type for a schema field for stronger typing.
   */
  type HydratedDocTypeHint<T> = T extends { __hydratedDocTypeHint: infer U } ? U
    : never;

  type DiscriminatorHydratedKey<TBaseSchema extends Schema> =
    ObtainSchemaGeneric<TBaseSchema, 'TSchemaOptions'> extends infer TSchemaOptions ?
      'discriminatorKey' extends keyof TSchemaOptions ?
        TSchemaOptions['discriminatorKey'] extends string ? TSchemaOptions['discriminatorKey'] : '__t'
      : '__t'
    : '__t';

  type DiscriminatorHydratedBaseType<TBaseSchema extends Schema> =
    InferHydratedDocTypeFromSchema<TBaseSchema> extends Record<DiscriminatorHydratedKey<TBaseSchema>, any> ?
      InferHydratedDocTypeFromSchema<TBaseSchema>
    : MergeType<InferHydratedDocTypeFromSchema<TBaseSchema>, { [K in DiscriminatorHydratedKey<TBaseSchema>]?: null }>;

  type ResolveDiscriminatorHydratedPathType<TBaseSchema extends Schema, TDiscriminators> =
    IsAny<TDiscriminators> extends true ? never
    : TDiscriminators extends Record<string, any> ?
      DiscriminatorHydratedBaseType<TBaseSchema> |
      {
        [K in keyof TDiscriminators]: TDiscriminators[K] extends Schema ?
          MergeType<InferHydratedDocTypeFromSchema<TBaseSchema>, InferHydratedDocTypeFromSchema<TDiscriminators[K]>> &
          { [KDiscriminatorKey in DiscriminatorHydratedKey<TBaseSchema>]: K }
        : never
      }[keyof TDiscriminators]
    : never;

  type HydratedDiscriminatorEnumType<T> = string extends keyof T ? never
    : number extends keyof T ? never
    : T extends { type: infer BaseType; discriminators: infer TDiscriminators } ?
      IsAny<BaseType> extends true ? never
      : BaseType extends Schema ?
        ResolveDiscriminatorHydratedPathType<BaseType, TDiscriminators>
      : never
    : never;

  // Keep the embedded schema's resolved fields, methods and virtuals. Only a
  // top-level model gets the generated version key.
  type HydratedSchemaArray<Enforced, Doc, Hydrated, Def, Options, Id,
    Raw = IsItRecordAndNotAny<Enforced> extends true ? Enforced : unknown extends Def ? Doc : InferRawDocType<Def, ResolveSchemaOptions<Options>>,
    Item = IsItRecordAndNotAny<Enforced> extends true
      ? Omit<Hydrated, Exclude<keyof Document | keyof Default__v<{ _id: unknown }, Options>, keyof Raw>>
      : unknown extends Def ? Raw : InferHydratedDocType<Def, ResolveSchemaOptions<Options>>> =
    ArrayItemId<Raw, Id, Options> extends false
      ? DocumentArrayWithoutId<StripId<Raw>, 'id' extends keyof Raw ? Item : Omit<Item, 'id'>>
      : Types.DocumentArray<Raw, Types.Subdocument<InferId<Raw>, unknown, Raw> & Item>;

  type HydratedInlineArray<T, Options, Key extends string,
    Def = T extends { _id: false } ? Omit<T, '_id'> : T,
    Raw = InferRawDocType<Def, { typeKey: Key }>,
    Item = InferHydratedDocType<Def, { typeKey: Key }>> =
    ArrayIdOption<Options, ArrayIdOption<T>> extends false
      ? DocumentArrayWithoutId<StripId<Raw>, Item>
      : Types.DocumentArray<Raw, Types.Subdocument<InferId<Raw>, unknown, Item> & Item>;

  /**
   * Same as inferSchemaType, except:
   *
   * 1. Replace `Types.DocumentArray` and `Types.Array` with vanilla `Array`
   * 2. Replace `ObtainDocumentPathType` with `ObtainHydratedDocumentPathType`
   * 3. Replace `ResolvePathType` with `ResolveHydratedPathType`
   *
   * @summary Resolve path type by returning the corresponding type.
   * @param {PathValueType} PathValueType Document definition path type.
   * @param {Options} Options Document definition path options except path type.
   * @param {TypeKey} TypeKey A generic of literal string type. Refers to the property used for path type definition.
   * @returns Type
   */
  type ResolveHydratedPathType<PathValueType, Options extends SchemaTypeOptions<PathValueType> = {}, TypeKey extends string = DefaultSchemaOptions['typeKey'], TypeHint = never, TDiscriminatorEnumType = never> =
    IsNotNever<TypeHint> extends true ? TypeHint
    : IsNotNever<TDiscriminatorEnumType> extends true ? TDiscriminatorEnumType
    : PathValueType extends Schema<any, any, any, any, any, any, any, any, infer THydratedDocumentType> ?
      THydratedDocumentType :
        PathValueType extends AnyArray<infer Item> ?
          IfEquals<Item, never, any[], Item extends Schema<infer E, any, any, any, any, any, infer S, infer Raw, infer H, infer D> ?
            HydratedSchemaArray<E, Raw, H, D, S, ArrayIdOption<Options>> :
            Item extends Record<TypeKey, any> ?
              Item[TypeKey] extends Schema<infer E, any, any, any, any, any, infer S, infer Raw, infer H, infer D> ?
                HydratedSchemaArray<E, Raw, H, D, S, ArrayIdOption<Item, ArrayIdOption<Options>>> :
              Item[TypeKey] extends Function | String ?
                Types.Array<ObtainHydratedDocumentPathType<Item, TypeKey>> :
                HydratedInlineArray<InlineArrayItem<Item, TypeKey>, Options, TypeKey> :
              IsSchemaTypeFromBuiltinClass<Item> extends true ?
                Types.Array<ResolveHydratedPathType<Item, { enum: Exclude<Options['enum'], undefined> }, TypeKey>> :
                IsItRecordAndNotAny<Item> extends true ?
                  Item extends Record<string, never> ?
                    Types.Array<ObtainHydratedDocumentPathType<Item, TypeKey>> :
                    HydratedInlineArray<Item, Options, TypeKey> :
                  Types.Array<ObtainHydratedDocumentPathType<Item, TypeKey>>
          >
    : PathValueType extends StringSchemaDefinition ? PathEnumOrString<Options['enum']>
    : IfEquals<PathValueType, String> extends true ? PathEnumOrString<Options['enum']>
    : PathValueType extends NumberSchemaDefinition ? Options['enum'] extends ReadonlyArray<any> ? Options['enum'][number] : number
    : PathValueType extends DateSchemaDefinition ? NativeDate
    : PathValueType extends BufferSchemaDefinition ? Buffer
    : PathValueType extends BooleanSchemaDefinition ? boolean
    : PathValueType extends ObjectIdSchemaDefinition ? Types.ObjectId
    : PathValueType extends Decimal128SchemaDefinition ? Types.Decimal128
    : PathValueType extends BigintSchemaDefinition ? bigint
    : PathValueType extends UuidSchemaDefinition ? UUID
    : PathValueType extends DoubleSchemaDefinition ? Types.Double
    : PathValueType extends typeof Schema.Types.Mixed ? any
    : PathValueType extends MapSchemaDefinition ? Map<string, ObtainHydratedDocumentPathType<Options['of']>>
    : IfEquals<PathValueType, ObjectConstructor> extends true ? any
    : PathValueType extends typeof SchemaType ? PathValueType['prototype']
    : PathValueType extends ArrayConstructor ? Types.Array<any>
    : PathValueType extends Record<string, any> ? InferHydratedDocType<PathValueType, { typeKey: TypeKey }>
    : unknown;
}
