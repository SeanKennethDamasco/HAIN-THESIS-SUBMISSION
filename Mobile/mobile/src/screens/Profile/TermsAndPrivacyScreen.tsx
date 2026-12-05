import React from "react";
import { View, TouchableOpacity, ScrollView, Linking } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, NavigationProp, ParamListBase } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";

// ─── Shared helper components ───────────────────────────────────────────────

function SectionHeading({ text }: { text: string }) {
  return (
    <Text style={{ fontSize: 15, fontWeight: "700", color: "#194132", marginTop: 20, marginBottom: 6 }}>
      {text}
    </Text>
  );
}

function Body({ text }: { text: string }) {
  return (
    <Text style={{ fontSize: 14, color: "#374151", lineHeight: 22 }}>
      {text}
    </Text>
  );
}

function LinkText({ label, url }: { label: string; url: string }) {
  return (
    <Text
      onPress={() => Linking.openURL(url).catch(() => {})}
      style={{ fontSize: 14, color: "#C2622A", lineHeight: 22, textDecorationLine: "underline" }}
      accessibilityRole="link"
    >
      {label}
    </Text>
  );
}

function BulletList({ items }: { items: string[] }) {
  return (
    <View style={{ marginTop: 4 }}>
      {items.map((item, i) => (
        <View key={i} style={{ flexDirection: "row", marginBottom: 4 }}>
          <Text style={{ fontSize: 14, color: "#374151", marginRight: 6 }}>•</Text>
          <Text style={{ fontSize: 14, color: "#374151", lineHeight: 22, flex: 1 }}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

function ScreenHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View
      className="flex-row items-center px-4 bg-gray-50"
      style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
    >
      <TouchableOpacity onPress={onBack} className="mr-3">
        <Ionicons name="arrow-back" size={26} color="#111827" />
      </TouchableOpacity>
      <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>{title}</Text>
    </View>
  );
}

function EffectiveDateBadge() {
  return (
    <View style={{ alignSelf: "flex-start", backgroundColor: "#e6f0ec", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4, marginBottom: 16 }}>
      <Text style={{ fontSize: 12, color: "#194132", fontWeight: "600" }}>Effective: 2025–2027 • Updated: July 19, 2026</Text>
    </View>
  );
}

// ─── Screen 1: TermsAndPrivacyScreen (default export) ───────────────────────

export default function TermsAndPrivacyScreen() {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <ScreenHeader title="Terms and Privacy" onBack={() => navigation.goBack()} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 96, paddingTop: 16 }}
      >
        <View className="px-4">
          <Text className="text-base font-semibold text-gray-500 uppercase mb-3">
            Legal
          </Text>
          <View className="bg-white rounded-xl overflow-hidden mb-6">
            <TouchableOpacity
              className="p-4 flex-row items-center justify-between border-b border-gray-100"
              onPress={() => navigation.navigate("TermsOfServiceScreen" as never)}
            >
              <View className="flex-row items-center flex-1">
                <Ionicons name="document-text-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Terms of Service</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </TouchableOpacity>
            <TouchableOpacity
              className="p-4 flex-row items-center justify-between"
              onPress={() => navigation.navigate("PrivacyPolicyScreen" as never)}
            >
              <View className="flex-row items-center flex-1">
                <Ionicons name="shield-checkmark-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Privacy Policy</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      {/* Fixed bottom info text */}
      <View
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          paddingBottom: 24,
          paddingHorizontal: 20,
          paddingTop: 12,
          backgroundColor: "#f9fafb",
        }}
      >
        <Text style={{ fontSize: 12, color: "#9ca3af", textAlign: "center", lineHeight: 18 }}>
          By using HAIN, you agree to our Terms of Service and Privacy Policy.
        </Text>
        <Text style={{ fontSize: 12, color: "#9ca3af", textAlign: "center", lineHeight: 18 }}>
          hainadmin@gmail.com
        </Text>
      </View>
    </SafeAreaView>
  );
}

// ─── Screen 2: TermsOfServiceScreen (named export) ──────────────────────────

export function TermsOfServiceScreen() {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <ScreenHeader title="Terms of Service" onBack={() => navigation.goBack()} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 60, paddingTop: 16 }}
      >
        <View className="px-4">
          <EffectiveDateBadge />

          <View style={{ backgroundColor: "white", borderRadius: 16, padding: 16 }}>

            <SectionHeading text="WELCOME TO HAIN" />
            <Body text="Welcome to HAIN. These Terms and Conditions explain the rules for using our mobile application and services. By downloading, accessing, creating an account, or using HAIN, you agree to these Terms. If you do not agree, please do not use the app." />
            <Body text={"\nHAIN is a smart meal planning and recipe management application that helps users organize their pantry, discover recipes, plan meals, and receive AI-powered cooking recommendations. These Terms outline your rights, responsibilities, and the conditions for using HAIN."} />

            <SectionHeading text="1. CREATING AN ACCOUNT" />

            <SectionHeading text="1.1 Age Requirement" />
            <Body text="You must be at least 18 years old to create a HAIN account. We verify your age during registration by asking for your birth date. If you are under 18, you will not be able to register. This requirement follows the Republic Act No. 10173, also known as the Data Privacy Act of 2012." />

            <SectionHeading text="1.2 Creating Your Account" />
            <Body text="You can create an account using your email address and password or by signing in with your Google or Facebook account. If you choose Google or Facebook for your first sign in, HAIN will automatically create a new account or connect it to an existing one." />
            <Body text={"\nTo help keep registrations secure, HAIN only accepts email addresses from supported providers, including Gmail, Yahoo Mail, Outlook, Hotmail, Live, iCloud, Me, Mac, ProtonMail, AOL Mail, and GMX Mail. Email addresses from unsupported providers cannot be used to register."} />

            <SectionHeading text="1.3 Password Requirements" />
            <Body text="To protect your account, your password must:" />
            <BulletList items={[
              "Be between 8 and 64 characters long.",
              "Include at least one uppercase letter.",
              "Include at least one lowercase letter.",
              "Include at least one number.",
              "Include at least one special character.",
              "Not contain any spaces.",
            ]} />
            <Body text="These requirements also apply whenever you change or reset your password." />

            <SectionHeading text="1.4 Stay Signed In" />
            <Body text={'When logging in, you can enable the Remember Me option to stay signed in on your device. This allows you to access HAIN without entering your password every time you open the app. You can log out at any time through your account settings.'} />

            <SectionHeading text="1.5 Keeping Your Account Secure" />
            <Body text="You are responsible for keeping your account credentials private. Please do not share your password with anyone. If you believe someone has accessed your account without your permission, contact us as soon as possible. Any activity that takes place under your account is your responsibility." />

            <SectionHeading text="2. MANAGING YOUR ACCOUNT" />

            <SectionHeading text="2.1 Updating Your Profile" />
            <Body text="You can update your profile information at any time through your account settings. This includes your display name, bio, profile photo, food preferences, dietary restrictions, allergens, and interests." />
            <Body text={"\nTo help maintain a safe community, all profile information should be accurate and appropriate. Display names containing emojis or unsupported characters may not be accepted."} />

            <SectionHeading text="2.2 Changing Your Password" />
            <Body text="You can change your password whenever you want through the app settings. Your new password must follow the same password requirements listed above." />

            <SectionHeading text="2.3 Forgot Your Password" />
            <Body text={'If you forget your password, you can request a password reset from the login screen by selecting Forgot Password. A reset link or verification code will be sent to your registered email address. For your security, the reset link is only valid for a limited time. If it expires, you can request a new one.'} />

            <SectionHeading text="2.4 Logging Out" />
            <Body text="You may log out of your account at any time through the app settings. Logging out ends your current session and removes your login token from the device. If you previously enabled Remember Me, logging out will also clear your saved login session." />

            <SectionHeading text="2.5 Deleting Account" />
            <Body text="You can request to delete your HAIN account through the app settings." />
            <Body text={"\nWhen you submit a deletion request, your account will first be marked for deletion instead of being removed immediately. A 30-day grace period gives you time to cancel the request if you change your mind. During this period, HAIN will show the status of your request and the scheduled date of permanent deletion."} />
            <Body text="If the request is not canceled within 30 days, your account and all associated personal information will be permanently deleted from our systems in accordance with the Data Privacy Act of 2012." />

            <SectionHeading text="3. USING THE APP" />

            <SectionHeading text="3.1 How You Can Use HAIN" />
            <Body text="HAIN is designed to discover and share recipes, manage your pantry, help you plan meals, and receive AI-powered meal recommendations based on your food preferences and available ingredients. You agree to use the app only for its intended purpose and in a way that follows applicable Philippine laws, including the Electronic Commerce Act of 2000 and the Cybercrime Prevention Act of 2012." />

            <SectionHeading text="3.2 Sharing Recipes and Community Content" />
            <Body text="HAIN allows users to share recipes, photos, comments, and other content with the community. You are responsible for ensuring that any content you submit is accurate, respectful, does not infringe on the rights of others, and complies with these Terms and applicable laws." />
            <Body text={"\nIf a post, comment, or other content you believe is inappropriate, you can report it using the report feature available in the app. HAIN may review, restrict, or remove content that is reported or found to violate these Terms, applicable laws, or our community standards. Repeated violations may result in account suspension or termination."} />

            <SectionHeading text="3.3 Community Recipes" />
            <Body text="Recipes shared by other HAIN users are created by the community and are not reviewed or verified by nutritionists. While HAIN may moderate content for compliance with these Terms, we do not guarantee the accuracy, quality, or safety of community submitted recipes. Use them at your own discretion." />
            <Body text={"\nOn the other hand, recipes identified as Official HAIN Recipes are reviewed by the development team or cook experts and are marked accordingly for easier identification."} />
            <Body text="But still, the accuracy of the finished procedure will depend on the user's physical performance, it's their choice to alter or not follow the established recipes." />

            <SectionHeading text="3.4 AI Meal Suggestions" />
            <Body text="HAIN uses the Mistral 7B Instruct model through the Hugging Face Inference API to generate meal recommendations. To provide more relevant suggestions, the AI considers your pantry ingredients, food preferences, dietary restrictions, and allergen profile." />
            <Body text={"\nRather than creating recipes entirely on its own, HAIN uses Retrieval-Augmented Generation (RAG), which allows the AI to search recipes stored in the HAIN database before generating recommendations. This helps AI not to create fake recipes and produce more accurate suggestions."} />

            <SectionHeading text="3.5 Health Disclaimer" />
            <Body text="Before using HAIN's AI meal recommendation features, you will be asked to acknowledge that all meal suggestions are provided for informational purposes only." />
            <Body text={"\nAlthough HAIN considers your food preferences and available ingredients, its recommendations should not be treated as medical, nutritional, or professional healthcare advice. If you have allergies, medical conditions, or special dietary needs, you should consult a qualified healthcare professional or registered dietitian before following any recommendation."} />
            <Body text={"\nTo improve the accuracy of meal suggestions, we strongly encourage you to complete your food preference and allergen profile. If this information is incomplete or missing, HAIN may provide more general recipe suggestions and may not be able to filter ingredients that could trigger allergies."} />
            <Body text={"\nLikewise, if your pantry has little or no information, meal recommendations and grocery lists may be less accurate because the AI has fewer details to work with."} />

            <SectionHeading text="3.6 AI Cooking Assistant" />
            <Body text="HAIN also includes an AI Cooking Assistant that can answer cooking-related questions and recommend ingredient substitutions using commonly available alternatives." />
            <Body text={"\nBecause responses are generated by artificial intelligence, they may not always be complete or accurate. Please use your own judgment before relying on any cooking instructions or recommendations."} />

            <SectionHeading text="3.7 Smart Meal Planner" />
            <Body text="HAIN allows you to create and manage personalized meal plans using your selected recipes or AI-generated recommendations. Meal plans are provided for convenience and organization only. You are responsible for reviewing your planned meals and ensuring they are suitable for your dietary needs, allergies, and personal preferences." />

            <SectionHeading text="3.8 Subscription Plans" />
            <Body text="HAIN offers three subscription plans to meet different user needs: Freemium, Basic, and Pro." />
            <Body text={"\nThe Freemium plan is free and provides access to the app's core features with certain usage limits. The Basic plan offers additional storage, higher AI usage limits, and more recipe management features through a monthly or yearly subscription. The Pro plan provides the full HAIN experience, including unlimited access to supported features and an ad-free experience."} />
            <Body text={"\nThe features available in each subscription plan are shown inside the app before you subscribe. Subscription prices, billing information, and renewal details are also displayed during the upgrade process."} />
            <Body text={"\nSome features, such as allergen and dietary filters, are available without limits across all plans because they are important for helping users receive safer and more personalized meal recommendations."} />
            <Body text={"\nFreemium and Basic users may see advertisements while using the app, while Pro users can enjoy an ad-free experience."} />

            <SectionHeading text="3.9 Acceptable Use" />
            <Body text="To help keep HAIN safe and enjoyable for everyone, you agree not to misuse the app. This includes, but is not limited to:" />
            <BulletList items={[
              "Bullying, harassing, or disrespecting other users.",
              "Posting spam, misleading content, or unauthorized advertisements.",
              "Sharing false health information or inaccurate food advice.",
              "Attempting to hack, damage, interfere with, or gain unauthorized access to the app or its servers.",
              "Using automated tools or bots to collect information from the app.",
              "Creating multiple accounts to bypass feature limits or community rules.",
            ]} />
            <Body text="Violating these rules may result in the removal of your content, suspension of your account, or other actions considered necessary by the HAIN team. Some activities may also violate applicable Philippine laws, including the Cybercrime Prevention Act of 2012." />

            <SectionHeading text="3.10 Cultural Respect" />
            <Body text="HAIN celebrates Filipino cuisine by featuring recipes from different regions, including Ilocano, Tagalog, Bicolano, Visayan, Mindanaoan, and Kapampangan dishes. The app also includes recipes from international cuisines such as Korean, Japanese, Chinese, Italian, and American." />
            <Body text={"\nDietary labels such as vegetarian, vegan, dairy-free, and similar categories are provided only to describe food preferences and are not intended to represent any religion, culture, or personal beliefs."} />
            <Body text={"\nWe encourage everyone to respect different cultures, traditions, and food preferences when sharing recipes or interacting with other members of the HAIN community."} />

            <SectionHeading text="4. INTELLECTUAL PROPERTY" />
            <Body text="All intellectual property related to HAIN, including its design, source code, logo, branding, and application features, belongs to the HAIN development team unless otherwise stated." />
            <Body text={"\nYou may not copy, modify, distribute, reproduce, or reverse-engineer any part of the application without our permission."} />
            <Body text={"\nRecipes, photos, and other content that you create and share remain your property. However, by posting content on HAIN, you give us permission to display and share it within the app so other users can view and interact with it."} />

            <SectionHeading text="5. LIMITATION OF LIABILITY" />
            <Body text={'While we work hard to provide accurate information and a reliable experience, HAIN is provided on an "as is" basis.'} />
            <Body text={"\nTo the extent permitted by law, HAIN and its developers are not responsible for any loss, damage, or inconvenience resulting from your use of the app. This includes, but is not limited to:"} />
            <BulletList items={[
              "Health concerns, allergic reactions, or dietary issues resulting from AI-generated meal suggestions or community-submitted recipes.",
              "Data loss caused by technical issues, system maintenance, or unexpected service interruptions.",
              "Any direct or indirect damages resulting from how the app is used.",
              "Errors, inaccuracies, or incomplete information generated by the AI features.",
            ]} />
            <Body text="By using HAIN, you acknowledge that you are responsible for your own decisions when using the app and its recommendations." />

            <SectionHeading text="6. CHANGES TO THESE TERMS" />
            <Body text="We may update these Terms and Conditions from time to time to reflect improvements to HAIN, new features, or changes in applicable laws." />
            <Body text={"\nIf we make significant changes, we will notify you through the app or by email whenever appropriate. By continuing to use HAIN after the updated Terms become effective, you agree to the revised Terms and Conditions."} />

            <SectionHeading text="7. GOVERNING LAW" />
            <Body text="These Terms and Conditions are governed by the laws of the Republic of the Philippines. This includes, but is not limited to:" />
            <BulletList items={[
              "Republic Act No. 10173 – Data Privacy Act of 2012",
              "Republic Act No. 8792 – Electronic Commerce Act of 2000",
              "Republic Act No. 10175 – Cybercrime Prevention Act of 2012",
            ]} />
            <Body text="If any provision of these Terms is found to be invalid or unenforceable, the remaining provisions will continue to remain in full force and effect." />

            <SectionHeading text="8. CONTACT US" />
            <Body text="If you have any questions, concerns, or feedback about these Terms and Conditions, you can contact the HAIN development team at:" />
            <Body text={"\nEmail: hainprivacy@gmail.com"} />

          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Screen 3: PrivacyPolicyScreen (named export) ───────────────────────────

export function PrivacyPolicyScreen() {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <ScreenHeader title="Privacy Policy" onBack={() => navigation.goBack()} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 60, paddingTop: 16 }}
      >
        <View className="px-4">
          <EffectiveDateBadge />

          <View style={{ backgroundColor: "white", borderRadius: 16, padding: 16 }}>

            <SectionHeading text="WELCOME TO HAIN" />
            <Body text="At HAIN, we value your privacy and are committed to protecting your personal information. This Privacy Policy explains what information we collect, how we use it, who we share it with, and the choices you have regarding your data." />
            <Body text={"\nBy creating an account or using HAIN, you agree to the collection and use of your information as described in this Privacy Policy."} />
            <Body text={"\nHAIN follows applicable privacy laws, including the Republic Act No. 10173 (Data Privacy Act of 2012), the General Data Protection Regulation (GDPR) for applicable users, and the California Consumer Privacy Act (CCPA)."} />

            <SectionHeading text="1. INFORMATION WE COLLECT" />
            <Body text="To provide HAIN's services, we collect information that you choose to provide and information generated while you use the app." />

            <SectionHeading text="1.1 Account Information" />
            <Body text="When you create an account, we collect your name, birthdate, email address, and account credentials. We also collect the profile information you choose to add, such as your display name, bio, profile photo, food preferences, dietary restrictions, allergen profile, interests, and preferred cuisines." />
            <Body text="Your birthdate is used only to verify that you meet HAIN's minimum age requirement of 18 years old." />

            <SectionHeading text="1.2 Sign-In Information" />
            <Body text="If you register using your email address, we securely store your email and an encrypted version of your password. We never store passwords in plain text." />
            <Body text="If you choose to sign in using Google or Facebook, we receive only the information needed to create or link your HAIN account." />

            <SectionHeading text="1.3 Content You Share" />
            <Body text="When you interact with the HAIN community, we collect the content you choose to share. This includes recipes, cooking instructions, photos, comments, likes, saved recipes, and reports submitted through the app." />
            <Body text="This information allows other users to interact with your public content and helps us maintain a safe community." />

            <SectionHeading text="1.4 Pantry and Meal Planning Information" />
            <Body text="To personalize your experience, HAIN collects the ingredients you add to your pantry, including categories and expiration dates. We also collect your meal plans, selected recipes, and grocery lists so that features such as AI meal recommendations and pantry management work as intended." />

            <SectionHeading text="1.5 App Activity" />
            <Body text="We collect information about how you use HAIN, including recipes you view, save, or like, AI requests you make, the features you use, and reports or feedback you submit. This helps us improve the app, identify issues, and provide a better experience for all users." />

            <SectionHeading text="1.6 Device Information" />
            <Body text="With your permission, HAIN may collect basic device information, such as your device type, operating system, and general location. This information is used to improve app performance and provide more relevant regional recipe suggestions." />

            <SectionHeading text="2. HOW WE USE YOUR INFORMATION" />
            <Body text="We use the information we collect to provide and improve HAIN's services." />
            <Body text="Your pantry contents, food preferences, dietary restrictions, and allergen profile help generate personalized AI meal suggestions. We also use your information to create and manage your account, support password recovery, maintain your profile, and allow you to sign in through supported authentication services." />
            <Body text="Information you choose to make public, such as recipes and community interactions, is displayed to other HAIN users through the community newsfeed." />
            <Body text="We also use app activity and anonymous usage statistics to improve features, fix technical issues, and better understand how HAIN is being used. These statistics do not identify you personally." />
            <Body text="If you subscribe to a Basic or Pro plan, your payment is processed by our trusted payment provider. HAIN does not store your complete payment card information." />
            <Body text="We may also use or disclose your information when required by law or a valid legal request." />

            <SectionHeading text="3. HOW THE AI USES YOUR INFORMATION" />
            <Body text="HAIN uses artificial intelligence to provide personalized meal suggestions and answer cooking-related questions. When you use these features, the information you provide, such as your pantry contents, food preferences, and allergen profile, is included in the request sent to the Hugging Face Inference API." />
            <Body text="To improve the quality of recommendations, HAIN uses Retrieval-Augmented Generation (RAG). This allows the AI to search recipes stored in the HAIN database before generating suggestions, making the results more accurate and relevant." />
            <Body text="Conversations with the AI Cooking Assistant are session-based and are not permanently stored unless you choose to save them. AI-generated responses are intended to assist you and should not be considered medical, nutritional, or professional advice." />

            <SectionHeading text="4. HOW WE SHARE YOUR INFORMATION" />
            <Body text="We respect your privacy and do not sell your personal information." />
            <Body text="Your public profile information, recipes, comments, and other community content may be visible to other registered HAIN users based on how you use the app." />
            <Body text="To provide AI-powered features, some information such as your pantry contents, food preferences, and allergen profile is securely shared with the Hugging Face Inference API for the sole purpose of generating meal recommendations and cooking assistance." />
            <Body text="We may also disclose your information when required by law, a valid court order, or when necessary to protect the safety of users or prevent illegal activity." />
            <Body text="Other than these situations, we do not share your personal information with advertisers, marketers, or unauthorized third parties." />

            <SectionHeading text="5. HOW WE PROTECT YOUR INFORMATION" />
            <Body text="Protecting your personal information is important to us. HAIN uses industry-standard security measures to help keep your data safe while you use the app." />
            <Body text="Your personal information stored in our database is protected using AES-256 encryption, while information sent between your device and our servers is secured through HTTPS/TLS encryption." />
            <Body text="Passwords are never stored in plain text. Instead, they are encrypted using bcrypt hashing to help prevent unauthorized access. Login sessions are managed through secure JSON Web Tokens (JWT), and your session automatically ends when you log out." />
            <Body text="We also use secure password reset tokens, role-based access controls, and input validation to reduce security risks and protect user information." />
            <Body text="Although we work to maintain a secure platform, no online service can guarantee complete security. We encourage you to use a strong password and keep your device protected at all times." />

            <SectionHeading text="6. HOW LONG WE KEEP YOUR INFORMATION" />
            <Body text="We keep your personal information only for as long as it is needed to provide HAIN's services or to meet legal obligations." />
            <Body text="If you request to delete your account, it will first enter a 30-day grace period. During this time, you may cancel your request if you change your mind. Once the grace period ends, your account and associated personal information will be permanently removed from our systems." />
            <Body text="Some information may be retained for a longer period if required by law or for ongoing legal matters. We may also keep anonymous, non-personal usage information to help improve HAIN and understand how the app is used." />

            <SectionHeading text="7. YOUR PRIVACY RIGHTS" />
            <Body text="We believe you should have control over your personal information. Depending on where you live, you may have certain rights regarding the information we collect and process." />

            <SectionHeading text="7.1 Rights Under the Data Privacy Act of 2012 (RA 10173)" />
            <Body text="If you are covered by the Data Privacy Act of 2012, you have the right to know what information we collect, access your personal information, correct inaccurate information, request the deletion of your account, obtain a copy of your personal data, object to certain types of data processing, and file a complaint with the National Privacy Commission if you believe your privacy rights have been violated." />

            <SectionHeading text="7.2 Rights Under GDPR" />
            <Body text="Users covered by the General Data Protection Regulation (GDPR) may also request a copy of their personal information, ask us to erase or restrict the processing of their data, transfer their information to another service, or submit a complaint to their local data protection authority." />

            <SectionHeading text="7.3 Rights Under CCPA" />
            <Body text="California residents covered by the California Consumer Privacy Act (CCPA) have the right to know what personal information we collect, request the deletion of their personal information, opt out of the sale of personal data, and receive equal service regardless of whether they choose to exercise these rights. HAIN does not sell personal information." />

            <SectionHeading text="7.4 How to Use Your Rights in HAIN" />
            <BulletList
              items={[
                "Access and portability: Profile → Settings → Privacy → Download My Data exports your account, profile, pantry, meal plans, grocery lists, food logs, saved recipes, posts, comments and likes as a JSON file.",
                "Correction: Profile → Settings → Update Profile lets you change your name, bio, preferences and allergens at any time.",
                "Erasure: Profile → Settings → Privacy → Delete Account starts a 30-day grace period. Log in or tap Cancel Deletion within 30 days to keep your account.",
                "Objection: Profile → Settings → Privacy → Share Anonymous Analytics can be turned off to stop counting you in usage statistics such as daily active users.",
                "Complaints: contact us at the email below, or file a complaint with the National Privacy Commission (see Section 11).",
              ]}
            />

            <SectionHeading text="7.5 Equal Service (Non-Discrimination)" />
            <Body text="Using any of these privacy rights will never reduce your service. We will not deny you features, charge you a different price, or give you a lower quality of service because you downloaded your data, corrected it, turned off analytics, or asked us to delete your account." />

            <SectionHeading text="8. AGE REQUIREMENT" />
            <Body text="HAIN is intended only for individuals who are 18 years of age or older. During registration, we verify your birthdate to confirm that you meet this requirement." />
            <Body text="If we discover that an account has been created by someone under the required age, we will remove the account and any related personal information. Parents or legal guardians who believe a minor has registered may contact us so we can investigate and take appropriate action." />

            <SectionHeading text="9. COOKIES AND APP STORAGE" />
            <Body text="HAIN uses cookies and local device storage to improve your experience. These technologies help keep you signed in, remember your preferences, and make the app load more efficiently." />
            <Body text="You can clear the app's stored data through your device settings at any time. Please note that doing so may sign you out of your account and reset your saved preferences." />

            <SectionHeading text="10. CHANGES TO THIS PRIVACY POLICY" />
            <Body text="We may update this Privacy Policy from time to time as HAIN introduces new features, improves existing services, or complies with changes in applicable laws." />
            <Body text="If we make significant changes, we will notify you through the app or by other appropriate means. By continuing to use HAIN after the updated Privacy Policy takes effect, you agree to the revised version." />

            <SectionHeading text="11. CONTACT US" />
            <Body text="If you have questions, concerns, or requests regarding this Privacy Policy or how we handle your personal information, you may contact us at:" />
            <Text style={{ fontSize: 14, color: "#374151", lineHeight: 22, marginTop: 8 }}>
              Email: <LinkText label="hainprivacy@gmail.com" url="mailto:hainprivacy@gmail.com" />
            </Text>
            <Body text={"\nIf you are located in the Philippines and believe your privacy rights have been violated, you may also file a complaint with the National Privacy Commission (NPC):"} />
            <Text style={{ fontSize: 14, color: "#374151", lineHeight: 22, marginTop: 4 }}>
              Website: <LinkText label="www.privacy.gov.ph" url="https://www.privacy.gov.ph" />
            </Text>

          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
