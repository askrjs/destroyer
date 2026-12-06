import { state } from "@askrjs/askr";
import { action, ActionForm, type ActionValidationError } from "@askrjs/askr/actions";
import { currentAuth } from "@askrjs/askr/router";
import { webMcpSubmit, webMcpTool } from "@askrjs/askr/webmcp";
import { schema } from "@askrjs/schema";
import {
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  Grid,
  Input,
  Label,
  NativeSelect,
  Text,
} from "@askrjs/themes/components";
import { operatorSettingsData, updateProfileAction } from "./settings-model";

const profileToolInput = schema.object({});
const profileToolOutput = schema.object({
  displayName: schema.string(),
  profileVisibility: schema.enum(["workspace", "private"]),
});

export function ProfileSettings() {
  const principal = currentAuth().principal;
  const settings = operatorSettingsData(principal?.id ?? "anonymous");
  const savedProfile = settings.data;
  const version = () => String(settings.data?.version ?? 1);
  webMcpTool({
    name: "read_profile_settings",
    description: "Read the signed-in operator's saved display name and profile visibility.",
    input: profileToolInput,
    output: profileToolOutput,
    annotations: { readOnlyHint: true },
    enabled: Boolean(principal && savedProfile),
    execute() {
      if (!savedProfile) throw new Error("Profile settings are unavailable.");
      return {
        displayName: savedProfile.displayName,
        profileVisibility: savedProfile.profileVisibility,
      };
    },
  });
  const update = action<
    {
      displayName: string;
      profileVisibility: "workspace" | "private";
      version: string;
    },
    { kind: "updated"; value: unknown } | { kind: "conflict" }
  >(updateProfileAction);
  const error = update.state().error as ActionValidationError | undefined;
  const validation = error?.kind === "invalid" ? error : undefined;
  const [displayName, setDisplayName] = state<string>(
    typeof validation?.values.displayName === "string"
      ? validation.values.displayName
      : String(settings.data?.displayName ?? principal?.name ?? ""),
  );
  const submittedVisibility = validation?.values.profileVisibility;
  const [visibility, setVisibility] = state<"workspace" | "private">(
    submittedVisibility === "workspace" || submittedVisibility === "private"
      ? submittedVisibility
      : (settings.data?.profileVisibility ?? "workspace"),
  );
  const mutationError = state("");
  const fieldError = validation?.fieldErrors.displayName?.[0];

  return (
    <Card variant="raised">
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>Personal details stored with optimistic version checks.</CardDescription>
        <CardAction>
          <Badge variant="success">Signed in</Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ActionForm
          action={updateProfileAction}
          toolname="edit_profile"
          tooldescription="Prefill the signed-in operator's display name and visibility for review and save."
          onSubmit={webMcpSubmit(() => {
            mutationError.set("");
            return update
              .submit({
                displayName: displayName(),
                profileVisibility: visibility(),
                version: version(),
              })
              .then((result) => {
                if (result.kind === "conflict") {
                  const message = "Settings changed in another session; reload and retry.";
                  mutationError.set(message);
                  return { kind: result.kind, message };
                }
                return { kind: result.kind };
              })
              .catch((error: unknown) => {
                const invalid = error as ActionValidationError | undefined;
                const displayNameError =
                  invalid?.kind === "invalid" ? invalid.fieldErrors?.displayName?.[0] : undefined;
                if (displayNameError) {
                  return { kind: "invalid", fieldErrors: { displayName: displayNameError } };
                }
                const message = "Profile update failed.";
                mutationError.set(error instanceof Error ? error.message : message);
                return { kind: "error", message };
              });
          })}
        >
          <input type="hidden" name="version" value={version} />
          <Grid columns={{ base: 1, md: 2 }} gap="md">
            <Field>
              <Label for="settings-name">Display name</Label>
              <Input
                id="settings-name"
                name="displayName"
                aria-invalid={fieldError ? "true" : undefined}
                aria-describedby={fieldError ? "settings-name-error" : undefined}
                value={displayName()}
                onInput={(event: Event) => setDisplayName((event.target as HTMLInputElement).value)}
              />
              {fieldError ? (
                <Text id="settings-name-error" tone="danger">
                  {fieldError}
                </Text>
              ) : null}
            </Field>
            <Field>
              <Label for="settings-email">Email</Label>
              <Input
                id="settings-email"
                value={typeof principal?.email === "string" ? principal.email : ""}
                readonly
              />
            </Field>
            <Field>
              <Label for="settings-visibility">Profile visibility</Label>
              <NativeSelect
                id="settings-visibility"
                name="profileVisibility"
                value={visibility()}
                onChange={(event: Event) => {
                  const value = (event.currentTarget as HTMLSelectElement).value;
                  if (value === "workspace" || value === "private") setVisibility(value);
                }}
              >
                <option value="workspace">Workspace members</option>
                <option value="private">Private</option>
              </NativeSelect>
            </Field>
          </Grid>
          {mutationError() ? (
            <Text tone="danger" role="alert">
              {mutationError()}
            </Text>
          ) : null}
          <Button type="submit" variant="primary" disabled={update.state().pending}>
            {update.state().pending ? "Saving…" : "Save profile"}
          </Button>
        </ActionForm>
      </CardContent>
    </Card>
  );
}
